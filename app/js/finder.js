// Mitra: find a squad (social step 4, stage three). Asked by the owner on 2026-12-24, as the last stage of "Go for it".
//
// What it does: the "Find a squad" button on the Feed tab. Pick an activity, what you bring and how long you have;
// Pantheon looks among your friends' searches and puts a squad together (engine/social-finder.js decides, step by step,
// on each player's own PC). When it is full, everybody presses Ready, and the leader copies the /invite lines.
// Relic cracking also matches the era, normal or Steel Path, and the relics held, and shows the fissures open now
// (the owner, 2026-12-25). A search of that kind names the relics of its era that I hold (names, no numbers) to the
// friends who get my squad posts, and asking to join one names mine to its leader; the page says so.
// What it sends where: my search is my squad post (squads.js), sealed for the friends who get squad posts; asking to
// join, leaving and Ready go as sealed mail to the squad's leader. The relay cannot read any of it, and matches nobody.
// What it keeps: social.me.finder, my search with my last choices. Nothing runs, and nothing is asked more often of the
// relay, while no search is on.
// What it asks the PC: the helper's world state (/api/world) for the fissures, once a minute while they are shown.
// What it refuses: matching with players who are not friends, and typing in the game: invites are copied and pasted.
'use strict';

const finder = { open: false, pick: null, toAll: true, message: '', busy: false, again: false, timer: null, clock: null, bar: null, hold: null, world: null, minute: 0 };
const FINDER_LOOK_MS = 10000;
const finderMine = () => (social.me && social.me.finder) || null;
const finderOn = () => !!(finderMine() && finderMine().on);
const finderPost = () => { const p = squadsMine(), f = finderMine(); return p && p.find && f && f.post === p.id ? p : null; };
const finderId = () => social.vault.dl.id;
// Friends' searches as last heard, ended and cancelled ones too: [{ id, name, post }].
const finderPosts = () => helpFriendsWith('squad', PantheonSquads.clean).filter(f => f.data.find).map(f => ({ id: f.id, name: f.name, post: f.data }));
// Keeps my search, and my squad post when it changed too: both at once, so no other step sees half of it.
async function finderSave(f, post) {
  social.me = Object.assign({}, social.me, { finder: f }, post ? { squad: post } : {});
  await socialSaveMe();
  if (post) { try { await helpPublish('squads', true); } catch (e) { /* the next look */ } }
}
// ---------- relics ----------
// What I hold and still need (help.js), worked out again when the account or the catalogue was read again; null until both are.
function finderHeld() {
  const acc = typeof account !== 'undefined' ? account : null, cat = typeof catalogueById !== 'undefined' ? catalogueById : null;
  if (!finder.hold || finder.hold.acc !== acc || finder.hold.cat !== cat) finder.hold = { acc, cat, data: helpRelicsMine(), eras: {} };
  return finder.hold.data;
}
// My relics of an era: PantheonSquadFinder.mineOf's rows, or null when not known.
function finderRelics(era) {
  const data = finderHeld();
  if (!data) return null;
  return finder.hold.eras[era] || (finder.hold.eras[era] = PantheonSquadFinder.mineOf(data, era, helpRewardsOf));
}
const finderNames = c => { const l = c ? finderRelics(c.era) : null; return l ? l.map(r => r.relic).slice(0, PantheonSquadFinder.RELICS_MAX) : null; };
// The world state's fissures, as last heard; asked for again once a minute while something shows them.
function finderFissures(c) {
  const now = Date.now(), w = finder.world || (finder.world = { at: 0, list: null });
  if (now - w.at > 60000) {
    w.at = now;
    shared('/api/world', () => api('/api/world'), { keepMs: 5000 }).then(a => { w.list = (a && a.world && a.world.fissureList) || w.list; finderRedraw(); }).catch(() => null);
  }
  return w.list ? PantheonSquadFinder.fissures(w.list, c, now) : null;
}
function finderFissureLines(c) {
  const list = finderFissures(c), now = Date.now(), name = c.era + (c.hard ? ' Steel Path' : '') + ' fissure';
  if (!list) return el('p', { class: 'dim' }, 'The open fissures are not known yet.');
  if (!list.length) return el('p', { class: 'dim' }, 'No ' + name + ' is open now. The game opens new ones through the day.');
  const place = f => (typeof kairosNode === 'function' && kairosNode(f.node)) || f.node, type = f => (typeof PantheonKairos !== 'undefined' && PantheonKairos.missionType ? PantheonKairos.missionType(f.type) : '');
  return el('ul', { class: 'plain finder-fissures' }, ...list.slice(0, 5).map(f => el('li', {}, el('b', {}, type(f) || 'Mission'), ' ', place(f), el('span', { class: 'dim' }, ' ' + Math.max(1, Math.round((f.to - now) / 60000)) + ' min left'))));
}
// A squad's relics, for its panel: which everybody holds, how many I have, and the fissures open for them.
function finderCrackPart(c, others) {
  const mine = finderRelics(c.era), of = n => (mine || []).find(r => PantheonSquadFinder.relicKey(r.relic) === PantheonSquadFinder.relicKey(n)), list = c.relics.slice(0, 5), more = c.relics.length - list.length;
  return el('div', { class: 'finder-crack' }, el('h3', {}, others ? 'You can all crack' : 'You can crack'),
    list.length ? el('ul', { class: 'plain' }, ...list.map(n => {
      const r = of(n);
      return el('li', {}, el('b', {}, n), r ? el('span', { class: 'dim' }, ' You have ' + PantheonHelpRelics.refsText(r.refs) + '.' + (r.need.length ? ' You need ' + r.need.join(', ') + ' from it.' : '')) : null);
    }), more > 0 ? el('li', { class: 'dim' }, 'and ' + more + ' more') : null) : el('p', { class: 'dim' }, 'Any ' + (c.era === 'Omnia' ? 'relic but Requiem' : c.era + ' relic') + '.'),
    c.part ? el('p', { class: 'dim' }, others ? 'Pantheon does not know everybody\'s relics here, so ask before you start.' : 'Pantheon has not read your relics yet, so friends are matched by the era alone.') : null,
    el('h3', {}, 'Open fissures'), finderFissureLines(c));
}
// One line for a friend's relic search in the feed.
function finderCrackLine(c) {
  const F = PantheonSquadFinder, mine = finderNames(c);
  if (!c.relics.length || !mine) return '';
  const both = F.common(c.relics, mine), miss = F.crackMiss(c, mine);
  return miss || 'You also hold ' + both.slice(0, 3).join(', ') + (both.length > 3 ? ' and ' + (both.length - 3) + ' more' : '') + '. "I\'m in" tells them which ' + (c.era === 'Omnia' ? 'relics' : c.era + ' relics') + ' you hold.';
}
async function finderMail(friendId, kind, data) {
  const c = PantheonContacts.find(social.contacts, friendId);
  if (!c || c.state !== 'friend' || !c.card) return;
  await socialPost('/api/social/out', [await requestsSeal(kind, data, c.card, Date.now() + PantheonSquadFinder.POST_MS)]);
  if (relayOn()) relaySync(false).catch(() => null);
}

// ---------- what the player does ----------
// o: { act, bring, mins, crack: { era, hard, relic ('' for any I hold) } for relic cracking }.
async function finderStart(o) {
  if (!relayOn()) throw new Error('Connect to the relay first, on the You tab: friends hear of your search through it.');
  if (!helpReaders('squads').length) throw new Error('Nobody gets your squad posts: tick "All my friends", or choose friends for "Squad posts" on the Sharing tab.');
  if (finderOn()) throw new Error('You are looking already.');
  const names = o.act === 'relics' && o.crack ? finderNames(o.crack) : null, crack = o.act === 'relics' && o.crack ? { era: o.crack.era, hard: o.crack.hard, relics: o.crack.relic ? [o.crack.relic] : names || [] } : null;
  if (crack && names && !names.length) throw new Error(PantheonSquadFinder.crackMiss({ era: crack.era, relics: [] }, names));
  const r = PantheonSquadFinder.start(Object.assign({}, o, { crack, now: Date.now() }));
  if (!r.ok) throw new Error(r.error);
  await finderSave(r.f);
  finderWatch();
  await finderRun();
}
// "I'm in" on a friend's search: asks that one, with or without a search of my own.
async function finderPick(owner, post) {
  const F = PantheonSquadFinder, now = Date.now(), f = finderMine(), mine = finderPost();
  if (!relayOn()) throw new Error('Connect to the relay first, on the You tab.');
  if (finderOn() && (f.in || f.done || (mine && mine.joined.length))) throw new Error('You are in a squad already. Leave it first.');
  if (finderOn() && f.ask && f.ask.post === post.id) return;
  const crack = post.find.crack, names = finderNames(crack), miss = F.crackMiss(crack, names);
  if (miss) throw new Error(miss);
  if (finderOn() && f.ask) await finderDo({ do: 'unask', owner: f.ask.owner, post: f.ask.post });
  const base = finderOn() ? finderMine() : F.start({ act: post.find.act, bring: f ? f.bring : [], mins: f ? f.mins : 30, just: post.id, crack: crack ? { era: crack.era, hard: crack.hard, relics: names || [] } : null, now }).f;
  await finderAsk(base, owner, post.id);
  finderWatch();
}
async function finderAsk(f, owner, post) {
  await finderSave(Object.assign({}, f, { ask: { owner, post, at: Date.now() } }));
  // For a relic squad: which of its era's relics I hold, or the one I picked for my own search.
  const x = finderPosts().find(y => y.id === owner && y.post.id === post), c = x && x.post.find.crack, own = f.crack && c && f.crack.era === c.era && f.crack.relics.length ? f.crack.relics : finderNames(c);
  await finderMail(owner, 'squad.join', Object.assign({ post, bring: f.bring }, c && own && own.length ? { relics: own } : {}));
}
// Stop looking, leave the squad, or (after the game's invites went out) be done with it.
async function finderStop(why) {
  const F = PantheonSquadFinder, f = finderMine(), mine = finderPost(), at = f.in || f.ask, done = f.done || !!(f.in && f.in.go);
  await finderSave(F.stop(f, why), mine && !mine.find.go ? PantheonSquads.cancel(mine) : null);
  finderWatch();
  if (at && !done) await finderMail(at.owner, 'squad.join', { post: at.post, leave: true });
}
async function finderReady() {
  const F = PantheonSquadFinder, f = finderMine(), mine = finderPost();
  if (mine) { const p = F.ready(mine, finderId(), mine.find.ready); if (p) await finderSave(Object.assign({}, f, { said: mine.find.ready }), p); return finderRun(); }
  const x = f.in && finderPosts().find(y => y.id === f.in.owner && y.post.id === f.in.post);
  if (!x || !x.post.find.ready) return null;
  await finderSave(Object.assign({}, f, { said: x.post.find.ready }));
  return finderMail(f.in.owner, 'squad.ready', { post: f.in.post, round: x.post.find.ready });
}
// The leader: go with those who are here, or without one of them.
async function finderGoWith() { const p = finderPost(); if (p && p.joined.length && !p.find.ready) await finderSave(Object.assign({}, finderMine(), { said: 0 }), PantheonSquadFinder.check(p, Date.now(), finderId())); }
async function finderWithout(tag) {
  const p = finderPost(), r = p ? PantheonSquadFinder.leave(p, tag, finderMine()) : { ok: false };
  if (r.ok) await finderSave(Object.assign({}, finderMine(), { no: (finderMine().no || []).concat(tag) }), r.post);
}

// ---------- what friends send me as a squad's leader ----------
// From squads.js, when my post is a search.
async function finderTakeJoin(r, c) {
  const F = PantheonSquadFinder, f = finderMine(), p = finderPost();
  if (!p || r.data.post !== p.id) return;
  if (r.data.leave) { const l = F.leave(p, r.from, f); if (l.ok) await finderSave(f, l.post); }
  else {
    const theirs = finderPosts().find(x => x.id === r.from), j = F.join(f, p, { id: r.from, name: c.name }, r.data.bring, theirs && theirs.post, Date.now(), r.data.relics);
    if (!j.ok) return;
    await finderSave(j.drop ? Object.assign({}, j.f, { ask: null }) : j.f, j.post);
    if (j.drop) await finderMail(f.ask.owner, 'squad.join', { post: f.ask.post, leave: true });
  }
  await finderRun();
}
HELP_SEALED['squad.ready'] = async (r, c) => {
  const p = finderPost();
  if (!p || !c || c.state !== 'friend' || !r.data || r.data.post !== p.id || !p.joined.some(j => j.tag === PantheonSquadFinder.tagOf(r.from))) return false;
  const next = PantheonSquadFinder.ready(p, r.from, r.data.round);
  if (next) { await finderSave(finderMine(), next); await finderRun(); }
  return false;
};

// ---------- the steps ----------
async function finderDo(a) {
  const F = PantheonSquadFinder, S = PantheonSquads, f = finderMine(), mine = finderPost(), skip = id => f.skip.concat(id).slice(-50);
  if (a.do === 'ask') return finderAsk(f, a.owner, a.post);
  if (a.do === 'post') {
    const p = F.post(f, PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(16))), Date.now());
    return finderSave(Object.assign({}, f, { post: p.id, posts: f.posts + 1 }), p);
  }
  if (a.do === 'in') return finderSave(Object.assign({}, f, { ask: null, in: { owner: a.owner, post: a.post, round: 0, go: false }, post: '' }), mine ? S.cancel(mine) : null);
  if (a.do === 'unask') {
    await finderSave(Object.assign({}, f, { ask: null, in: null, skip: skip(a.post) }));
    return finderMail(a.owner, 'squad.join', { post: a.post, leave: true });
  }
  if (a.do === 'lost') return finderSave(a.stop ? F.stop(f, 'away') : Object.assign({}, f, { in: null, skip: skip(f.in.post) }));
  if (a.do === 'check') return finderSave(f, F.check(mine, Date.now(), ''));
  if (a.do === 'go') return finderSave(Object.assign({}, f, { done: true }), Object.assign({}, mine, { find: Object.assign({}, mine.find, { go: true }) }));
  if (a.do === 'late') {
    if (a.stop) return finderSave(F.stop(f, 'away'), S.cancel(mine));
    return finderSave(f, a.out.reduce((p, tag) => F.leave(p, tag, f).post, mine));
  }
  return finderSave(F.stop(f, a.why), mine && !mine.find.go ? S.cancel(mine) : null);   // end
}
// Does what is next until nothing is. One at a time; news that comes meanwhile is looked at after it.
async function finderRun() {
  if (finder.busy) { finder.again = true; return; }
  if (!finderOn() || social.state !== 'ready' || !social.vault) return;
  finder.busy = true;
  try {
    for (let i = 0; i < 12; i++) {
      finder.again = false;
      const f0 = finderMine(), posts = finderPosts(), f = PantheonSquadFinder.note(f0, posts, finderId());
      if (f !== f0) await finderSave(f);
      // Someone I removed or blocked since is not in my squad any more.
      const p = finderPost(), odd = p && !p.find.go && p.joined.find(j => !(social.contacts.list || []).some(c => c.state === 'friend' && PantheonSquadFinder.tagOf(c.id) === j.tag));
      if (odd) { await finderWithout(odd.tag); continue; }
      const a = PantheonSquadFinder.step({ f: finderMine(), mine: finderPost(), me: finderId(), posts, hold: finderNames, now: Date.now() });
      if (a.do === 'none') { if (finder.again) continue; break; }
      await finderDo(a);
    }
  } finally { finder.busy = false; }
  finderWatch();
}
// While a search is on: what is next every 10 seconds, also while Pantheon is behind the game. A look asks only this
// PC's helper what the live link heard, and the relay only when there is news or a usual check is due (relay.js); the
// search asks for the link to stay open while Pantheon is hidden (relayKeepLive).
async function finderTick() {
  if (!finderOn()) { finderWatch(); return; }
  if (relayOn() && PantheonActive.state() !== 'active') await relayTick().catch(() => null);   // (in use, relay.js looks this often itself)
  await finderRun();
  finderShow();
  const f = finderMine(), minute = Math.floor(Date.now() / 60000);   // the fissures' minutes left
  if (f && f.on && f.crack && finder.minute !== minute) { finder.minute = minute; finderRedraw(); }
}
function finderWatch() {
  if (typeof PantheonActive === 'undefined') return;
  const keep = ms => { if (typeof relayKeepLive === 'function') relayKeepLive(ms); };
  if (finderOn() && !finder.timer) {
    keep(PantheonSquadFinder.POST_MS);
    finder.timer = PantheonActive.every(FINDER_LOOK_MS, finderTick, { whenAway: 'run', whenHidden: 'run' });
    finder.clock = PantheonActive.every(1000, finderClock, { whenAway: 'run' });
  } else if (!finderOn() && finder.timer) { keep(0); finder.timer.stop(); finder.clock.stop(); finder.timer = finder.clock = null; finderShow(); }
}

// ---------- the page ----------
// Where my search stands: { step: pick | look | ask | wait | ready | go, post, owner, lead }.
function finderWhere() {
  const f = finderMine(), mine = finderPost();
  if (!f || !f.on) return { step: 'pick' };
  if (f.in) {
    const x = finderPosts().find(y => y.id === f.in.owner && y.post.id === f.in.post);
    if (x) return { step: x.post.find.go ? 'go' : x.post.find.ready ? 'ready' : 'wait', post: x.post, owner: { id: x.id, name: x.name }, lead: false };
  }
  const own = { id: finderId(), name: 'You' };
  if (mine && (mine.find.go || mine.find.ready)) return { step: mine.find.go ? 'go' : 'ready', post: mine, owner: own, lead: true };
  if (f.ask) { const x = finderPosts().find(y => y.id === f.ask.owner); return { step: 'ask', owner: { id: f.ask.owner, name: x ? x.name : 'your friend' } }; }
  return { step: 'look', post: mine, owner: own, lead: true };
}
const finderSaid = (w) => { const f = finderMine(); return w.lead ? w.post.find.ok.includes(PantheonSquadFinder.tagOf(finderId())) : !!f.said && f.said === w.post.find.ready; };
const finderSpan = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function finderClockText(w) {
  const now = Date.now(), f = finderMine();
  if (w.step === 'ready') return finderSpan(Math.min(PantheonSquadFinder.READY_MS, w.post.find.ready - now)) + ' left';
  return f && f.since ? finderSpan(now - f.since) : '';
}
function finderClock() {
  const n = document.querySelector('[data-finder-clock]');
  if (n && finderOn()) { const t = finderClockText(finderWhere()); if (n.textContent !== t) n.textContent = t; }
}
// A line at the foot of every other page when the squad waits for the player.
let finderShown = '';
// The squad part alone, in its place: a page redraw waits while the player types in the post box, and a ready check
// must not.
function finderRedraw() {
  const old = document.querySelector('[data-finder]');
  if (!old) return;
  const held = old.contains(document.activeElement) ? document.activeElement.textContent : null, now = finderSection();
  old.replaceWith(now);
  const again = held === null ? null : [...now.querySelectorAll('button')].find(b => b.textContent === held && !b.disabled);
  if (again) again.focus({ preventScroll: true });
}
function finderShow() {
  const w = social.state === 'ready' && social.vault ? finderWhere() : { step: 'pick' }, key = JSON.stringify([w.step, w.post && w.post.joined, w.post && w.post.find, finderOn()]);
  if (key !== finderShown) { finderShown = key; finderRedraw(); socialRedraw(); }
  const text = w.step === 'ready' && !finderSaid(w) ? 'Your squad is here. Ready?' : w.step === 'go' ? (w.lead ? 'Everyone is ready. You send the invites.' : 'Everyone is ready. ' + w.owner.name + ' invites you in Warframe.') : '';
  const want = current === 'friends' ? '' : text;
  if (!want) { if (finder.bar) { finder.bar.remove(); finder.bar = null; } return; }
  if (finder.bar && finder.bar.dataset.text === want) return;
  if (finder.bar) finder.bar.remove();
  finder.bar = el('div', { class: 'finder-bar no-names', role: 'status', 'data-text': want }, el('span', {}, want), el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: () => { feedGo('feed'); finderShow(); } }, 'Open'));
  document.body.append(finder.bar);
}
const finderTry = fn => async () => {
  finder.message = '';
  try { await fn(); } catch (e) { finder.message = socialErr(e); }
  finderShow(); finderRedraw(); socialRedraw();
};
const finderButton = (label, fn, main) => el('button', { class: 'btn ' + (main ? 'btn-main' : 'btn-secondary'), type: 'button', onclick: finderTry(fn) }, label);
// The four places of the squad: who is in, what they bring, and whether they are ready.
function finderSlots(w) {
  const me = PantheonSquadFinder.tagOf(finderId()), list = PantheonSquadFinder.members(w.post, w.owner), ready = w.step === 'ready';
  const idOf = tag => (tag === me ? finderId() : ((social.contacts.list || []).find(c => PantheonSquadFinder.tagOf(c.id) === tag) || {}).id || tag);
  return el('ul', { class: 'plain finder-slots' }, ...list.map(m => {
    const ok = m.ready || (m.tag === me && finderSaid(w));
    return el('li', { class: 'finder-slot' }, playerFace(idOf(m.tag), m.name), el('b', { class: 'no-names' }, m.tag === me ? 'You' : m.name), m.lead ? el('span', { class: 'dim' }, 'Leads') : null, m.bring ? el('span', { class: 'dim' }, m.bring) : null,
      ready ? el('span', { class: ok ? 'finder-ok' : 'dim' }, ok ? 'Ready' : 'Not yet') : null,
      w.lead && w.step === 'look' && m.tag !== me ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-label': 'Look on without ' + m.name, onclick: finderTry(() => finderWithout(m.tag)) }, 'Not with them') : null);
  }), ...Array.from({ length: 4 - list.length }, () => el('li', { class: 'finder-slot finder-free' }, 'Free')));
}
// Without the live link, news comes at the relay's own pace of some minutes: said, not hurried.
const finderSlow = () => !(typeof relay !== 'undefined' && relay.live && relay.live.state === 'open');
const FINDER_SLOW = 'Live updates are off now, so answers can take some minutes.';
const FINDER_ENDED = { time: 'Nobody was found in half an hour, so the search stopped.', away: 'You did not answer the ready check, so your search stopped.', often: 'Your squads kept falling apart, so the search stopped. Start it again when you like.', just: 'That squad filled up or closed before you were in.' };
function finderPickForm(status) {
  const F = PantheonSquadFinder, last = finderMine(), p = finder.pick || (finder.pick = { act: (last && last.act) || '', bring: (last && last.bring) || [], mins: (last && last.mins) || 30, crack: last && last.crack ? { era: last.crack.era, hard: last.crack.hard, relic: '' } : { era: '', hard: false, relic: '' } });
  const chip = (label, on, set) => el('button', { class: 'btn btn-secondary btn-small feed-pick', type: 'button', 'aria-pressed': String(on), onclick: () => { set(); finder.message = ''; socialRedraw(); } }, label);
  const group = (label, ...kids) => el('div', {}, el('h3', {}, label), el('div', { class: 'chip-row', role: 'group', 'aria-label': label }, ...kids));
  const readers = helpReaders('squads').length, friends = socialFriends().length, own = squadsMine();
  const toAll = readers || !friends ? null : el('input', Object.assign({ type: 'checkbox' }, finder.toAll ? { checked: '' } : {}));
  if (toAll) toAll.addEventListener('change', () => { finder.toAll = toAll.checked; });
  const go = finderButton('Find a squad', async () => { if (toAll && finder.toAll) await socialSetAudience('squads', 'all'); await finderStart(p); finder.open = false; finder.pick = null; }, true);
  const relics = p.act === 'relics', held = relics && p.crack.era ? finderRelics(p.crack.era) : null, none = held && !held.length;
  if (!p.act || !friends || (relics && (!p.crack.era || none))) go.disabled = true;
  return el('section', { class: 'section finder', 'data-finder': '' }, el('h2', {}, 'Find a squad'),
    group('Activity', ...F.ACTS.map(a => chip(a.name, p.act === a.id, () => { p.act = a.id; }))),
    relics ? group('Relics', ...F.ERAS.map(e => { const l = finderRelics(e.id); return chip(e.id + (l ? ' (' + l.length + ')' : ''), p.crack.era === e.id, () => { p.crack.era = e.id; p.crack.relic = ''; }); })) : null,
    relics ? group('Fissures', chip('Normal', !p.crack.hard, () => { p.crack.hard = false; }), chip('Steel Path', p.crack.hard, () => { p.crack.hard = true; })) : null,
    relics && p.crack.era ? finderPickRelic(p.crack, held) : null,
    group('You bring (up to two)', ...F.BRINGS.map(b => chip(b.label, p.bring.includes(b.id), () => { p.bring = p.bring.includes(b.id) ? p.bring.filter(x => x !== b.id) : p.bring.concat(b.id).slice(-F.BRING_MAX); }))),
    group('You have', ...F.TIMES.map(t => chip(t.label, p.mins === t.min, () => { p.mins = t.min; }))),
    toAll ? el('label', { class: 'share-pick' }, toAll, el('span', {}, 'All my friends get my squad posts (change it on the Sharing tab)')) : null,
    el('p', { class: 'dim' }, !friends ? 'Add a friend first: squads are found among friends only.' : 'Among friends only. Those who get your squad posts see that you are looking and who joins.' + (own && !own.find && ['open', 'full'].includes(PantheonSquads.stateOf(own, Date.now())) ? ' It replaces the squad you posted.' : '')
      + (relics && friends && held && held.length ? ' They also see which ' + (p.crack.era === 'Omnia' ? 'relics' : p.crack.era + ' relics') + ' you hold, by name.' : '')),
    el('div', { class: 'row-actions' }, go, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { finder.open = false; finder.message = ''; socialRedraw(); } }, 'Cancel')), status);
}
// Which relic: any of the era that I hold, or one; and the fissures open for it.
function finderPickRelic(c, held) {
  const pick = held && held.length ? el('select', { class: 'field', 'aria-label': 'Which relic' }, el('option', { value: '' }, 'Any of my ' + held.length + (c.era === 'Omnia' ? '' : ' ' + c.era) + ' relics'),
    ...held.slice(0, PantheonSquadFinder.RELICS_MAX).map(r => el('option', Object.assign({ value: r.relic }, c.relic === r.relic ? { selected: '' } : {}), r.relic + ' x' + r.n + (r.need.length ? ' (gives ' + r.need.join(', ') + ', which you need)' : '')))) : null;
  if (pick) pick.addEventListener('change', () => { c.relic = pick.value; });
  return el('div', { class: 'finder-crack' }, pick || el('p', { class: 'dim' }, held ? PantheonSquadFinder.crackMiss({ era: c.era, relics: [] }, []) : 'Pantheon has not read your relics yet, so friends are matched by the era alone.'),
    pick ? el('p', { class: 'dim' }, 'Pantheon brings together friends who hold a relic in common.') : null, el('h3', {}, 'Open fissures'), finderFissureLines(c));
}
// The Feed tab's squad part: two buttons, the choices, or the squad as it comes together.
function finderSection() {
  const F = PantheonSquadFinder, S = PantheonSquads, w = finderWhere(), f = finderMine(), status = el('p', { class: 'share-status', role: 'status' }, finder.message);
  if (w.step === 'pick') {
    if (finder.open) return finderPickForm(status);
    if (!finder.message && f && FINDER_ENDED[f.why]) status.textContent = FINDER_ENDED[f.why];
    return el('div', { class: 'finder-start', 'data-finder': '' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { finder.open = true; finder.message = ''; socialRedraw(); } }, 'Find a squad'),
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => squadsPostWindow() }, 'Post a squad'), status);
  }
  const crack = w.post ? w.post.find.crack : null, act = crack ? 'Cracking ' + F.crackText(crack) : F.actOf(w.post ? w.post.find.act : f.act).name, others = w.post ? w.post.joined.map(j => j.name) : [], acts = [];
  let head = act, text = '';
  if (w.step === 'look') {
    const n = finderPosts().filter(x => S.stateOf(x.post, Date.now()) === 'open').length;
    text = others.length ? 'You lead. Pantheon asks everybody once the squad is full, or when you say so.' : 'Looking among your friends. ' + (n ? PantheonFormat.plural(n, 'friend is', 'friends are') + ' looking for a squad now.' : 'No friend is looking for a squad now; they see yours in their feed.');
    if (finderSlow()) text += ' ' + FINDER_SLOW;
    if (others.length) acts.push(finderButton('Go with ' + (others.length + 1), finderGoWith, true));
    acts.push(finderButton('Stop looking', () => finderStop('')));
  } else if (w.step === 'ask') {
    text = 'Asking to join ' + w.owner.name + '. Their Pantheon answers when it is open.' + (finderSlow() ? ' ' + FINDER_SLOW : '');
    acts.push(finderButton('Stop looking', () => finderStop('')));
  } else if (w.step === 'wait') {
    text = 'You are in ' + w.owner.name + '\'s squad. When it is full, or ' + w.owner.name + ' says so, everybody is asked if they are ready.';
    acts.push(finderButton('Leave', () => finderStop('')));
  } else if (w.step === 'ready') {
    head = 'Everybody ready?'; text = act + '. Who does not answer in time is left out.';
    if (!finderSaid(w)) acts.push(finderButton('Ready', finderReady, true));
    acts.push(finderButton('Leave', () => finderStop('')));
  } else {
    head = 'Everyone is ready.' + (w.lead ? ' You lead.' : '');
    text = w.lead ? 'Paste each line in Warframe\'s chat. Pantheon can\'t invite for you.' : w.owner.name + ' invites you in Warframe. Accept the invite there.';
    acts.push(finderButton('Write a post about it', async () => {
      const names = PantheonSquadFinder.members(w.post, w.owner).filter(m => m.tag !== F.tagOf(finderId())).map(m => m.name);
      if (!feedView.text) { feedView.text = act + ' with ' + names.join(', ') + '. '; feedView.tag = 'mission'; }
      await finderStop('');
    }), finderButton('Done', () => finderStop('')));
  }
  const lines = w.step === 'go' && w.lead ? S.invites(w.post) : [];
  return el('section', { class: 'section finder', 'data-finder': '', 'aria-label': 'Find a squad' },
    el('div', { class: 'finder-head' }, el('h2', {}, head), w.step === 'go' ? null : el('span', { class: 'finder-clock', 'data-finder-clock': '' }, finderClockText(w))),
    el('p', { class: 'no-names' }, text), w.post ? finderSlots(w) : null, crack && w.step !== 'ready' ? finderCrackPart(crack, others.length > 0) : null,
    lines.length ? el('ul', { class: 'plain finder-lines no-names' }, ...lines.map(l => el('li', {}, el('code', {}, l), helpCopyButton(l, 'Copy', status)))) : null,
    el('div', { class: 'row-actions' }, ...acts), status);
}
// A search that was on when Pantheon closed goes on (or ends) once the identity is read.
if (typeof PantheonActive !== 'undefined') {
  const wait = PantheonActive.every(5000, () => { if (social.state === 'ready') { wait.stop(); finderWatch(); } }, { whenAway: 'run', whenHidden: 'run' });
}
