// Tests for reports, the name listing and forget (app/js/engine/social-report.js): the relay's ten reasons in its
// order, a report body names the key, the reason, what was reported and the note (cleaned, at most 500 characters),
// the export file's name, what "Forget me" clears and keeps, and when the name listing still has to go. Made-up keys.
'use strict';

(function (T) {
  const R = window.PantheonReport;
  const FP = 'ab'.repeat(32), HASH = 'cd'.repeat(32);

  T('report: the relay\'s ten reasons, child safety among them; a body names the key, the reason, what it was and the note', () => {
    const b = R.build({ target: FP, reason: 'spam', what: 'squad', text: 'Axi A1 radshare\u0000 now', note: '  sells  plat for money ', hash: HASH });
    const bare = R.build({ target: FP, reason: 'other', what: 'friend' });
    return R.REASONS.map(r => r.id).join() === 'harassment,sexual,threats,spam,impersonation,rmt,cheating,personal_info,child_safety,other'
      && b.ok && b.body.target === FP && b.body.reason === 'spam' && b.body.hash === HASH
      && b.body.note === 'About a squad post. It said: "Axi A1 radshare now". sells plat for money'
      && bare.ok && bare.body.note === 'About a friend.' && !('hash' in bare.body);
  });

  T('report: refused without a key or a reason; the note is cut at 500; a bad hash is left out', () => {
    const long = R.build({ target: FP, reason: 'other', what: 'request', note: 'x'.repeat(900), hash: 'nope' });
    return !R.build({ target: 'short', reason: 'spam' }).ok && !R.build({ target: FP, reason: 'rude' }).ok && !R.build(null).ok
      && long.ok && long.body.note.length === 500 && !('hash' in long.body);
  });

  T('export and forget: the file is named by the day; forget clears the relay\'s fields and keeps the identity, friends\' rules and choices', () => {
    const me = { card: { seq: 3 }, conduct: { v: 1, at: 5 }, sharing: { a: 1 }, age: true, nameList: false, nameListSent: false, relay: { on: true, url: 'x', keys: ['k'] },
      refused: ['f'], askersSent: 'any', requests: { in: [], out: [] }, help: { goals: {} }, squad: { id: 'p' }, squadAsked: {}, presence: { away: true, last: { n: 3 }, first: 9 } };
    const f = R.forgetLocal(me);
    return R.exportName(Date.UTC(2026, 11, 20, 23, 0)) === 'pantheon-relay-data-2026-12-20.json'
      && f.card.seq === 3 && f.conduct.v === 1 && f.sharing.a === 1 && f.age === true && f.nameList === false
      && f.relay.on === false && !f.relay.keys && R.RELAY_FIELDS.every(k => !(k in f)) && f.presence.away === true && !f.presence.last
      && me.relay.on === true && R.forgetLocal({ presence: { last: 1 } }).presence.away === undefined;
  });

  T('name listing: listed unless "Don\'t list my name"; it goes to the relay when it or the card\'s name changed, never without a name', () => {
    const card = { name: 'Made-Up Tenno' }, sent = { list: true, name: 'Made-Up Tenno' };
    const a = R.nameStep({ card }), b = R.nameStep({ card, nameListSent: sent }), c = R.nameStep({ card, nameList: false, nameListSent: sent });
    const d = R.nameStep({ card, nameList: false, nameListSent: { list: false, name: '' } }), e = R.nameStep({ card: { name: 'New Name' }, nameListSent: sent });
    const none = R.nameStep({ card: {} }), offNever = R.nameStep({ card, nameList: false });
    return a.want && a.send && a.name === 'Made-Up Tenno' && !b.send && !c.want && c.send && !d.send && e.send && !none.send && !offNever.send;
  });
})(window.PantheonTest);
