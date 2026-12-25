// Tests for the relay moderator's queue and actions (app/js/engine/social-moderation.js): the X-Pnth-Admin signature
// matches a fixed vector (RFC 8032's test key 3, a published test key; the relay's own tests accept the same header),
// a file that is not an Ed25519 key is refused, the queue puts child safety first and the oldest first, a report's note
// is read back into its parts, each action's body and statement of reasons, and the sealed-evidence state. Made-up keys.
'use strict';

(function (T) {
  const M = window.PantheonModeration;
  const FP = 'ab'.repeat(32), BY = 'cd'.repeat(32);
  // RFC 8032 test 3's seed in Ed25519 PKCS#8, as the relay's make-key.mjs writes a key file (a published test key).
  const KEY = 'MC4CAQAwBQYDK2VwBCIEIMWqjfQ_n4N77bdELzHct7Fm04U1B28JS4XOOi4LRFj3';
  const VECTOR = '1._FHNjmIYoaONpH7QAjDwWAgW7RO6MwOsXeuRFUiQgCU.1797768000000.BwcHBwcHBwcHBwcHBwcHBw.wXrImSTWm1AH-vipxODbqr3hQFOGvCUbOYlqtKoFByPYXGoFUeFP5tCBMp0OLUesmOwsjuQBlC4eYnVz6-HaBw';

  T('moderation: the admin signature is the fixed vector the relay accepts (same bytes, same key, same header)', async () => {
    const h = await M.adminHeader({ keyText: KEY + '\n', method: 'POST', path: '/v1/admin/reports', body: '{"state":"open"}', host: 'Relay.Test', now: 1797768000000, nonce: new Uint8Array(16).fill(7) });
    const fresh = await M.adminHeader({ keyText: KEY, path: '/v1/admin/warn', body: '{}', host: 'relay.test', now: 1797768000000 });
    return h.ok && h.header === VECTOR && h.pub === '_FHNjmIYoaONpH7QAjDwWAgW7RO6MwOsXeuRFUiQgCU'
      && fresh.ok && fresh.header.split('.').length === 5 && fresh.header.split('.')[3] !== 'BwcHBwcHBwcHBwcHBwcHBw';
  });

  T('moderation: a file that is not an Ed25519 key (another key type, a cut line, text) is refused before anything is signed', async () => {
    const x25519 = 'MC4CAQAwBQYDK2VuBCIEIMWqjfQ_n4N77bdELzHct7Fm04U1B28JS4XOOi4LRFj3';   // the X25519 header (1.3.101.110)
    const results = await Promise.all([x25519, KEY.slice(0, 60), 'hello', '', KEY + 'AA'].map(k => M.adminHeader({ keyText: k, path: '/v1/admin/reports', body: '', host: 'relay.test' })));
    return results.every(r => !r.ok && /not a moderator key file/.test(r.error)) && !!M.keyBytes(KEY) && !M.keyBytes(x25519);
  });

  T('moderation: the queue puts child safety first, then threats and personal information, each oldest first', () => {
    const now = 10 * 86400000;
    const rows = [
      { id: 1, reason: 'spam', lane: 'normal', t: now - 3600000, target: FP, by_fp: BY, note: 'About a friend.', target_made: now - 9 * 86400000, by_made: now - 86400000, target_actions: 2, weight: 1 },
      { id: 2, reason: 'child_safety', lane: 'child', t: now - 60000, target: FP, by_fp: BY, note: 'About a friend request. It said: "how old are you". worried', target_made: now - 86400000, target_actions: 0, weight: 0.25, record: '{"sender":"' + FP + '","matchesTarget":true}' },
      { id: 3, reason: 'threats', lane: 'urgent', t: now - 7200000, target: FP, by_fp: BY, note: 'About a squad post. It said: "x". ', weight: 0 },
      { id: 4, reason: 'child_safety', lane: 'child', t: now - 120000, target: FP, by_fp: BY, note: 'free words', evidence: 'abc', target_made: null },
      { id: 0, reason: 'spam' }];
    const q = M.queue(rows, now), [child, urgent, normal] = q.lanes;
    const r2 = child.items[1];
    return q.count === 4 && child.id === 'child' && child.items.map(r => r.id).join() === '4,2' && urgent.items[0].id === 3 && normal.items[0].id === 1
      && r2.what === 'a friend request' && r2.said === 'how old are you' && r2.own === 'worried' && r2.record.matchesTarget === true && r2.weight === 0.25
      && r2.reasonLabel === 'Child safety' && M.span(r2.age) === '1 minute' && M.span(normal.items[0].age) === '1 hour' && M.span(normal.items[0].targetAge) === '9 days'
      && normal.items[0].pastActions === 2 && child.items[0].own === 'free words' && child.items[0].sealed && child.items[0].targetGone
      && /^Not recorded/.test(M.recordText(null)) && /this key sent it/.test(M.recordText(r2.record)) && /NCMEC/.test(child.first);
  });

  T('moderation: each action\'s body (rule, statement of reasons, days, report) and its refusals', () => {
    const notice = M.noticeFor('banForGood', { rule: 'rule2', appeal: 'contact@example.test' });
    const ban = M.actionBody('banForGood', { fp: FP, rule: 'rule2', notice, report: 7 });
    const lim = M.actionBody('limit7', { fp: FP, rule: 'rule1', notice: M.noticeFor('limit7', { rule: 'rule1' }) });
    const warn = M.actionBody('warn', { fp: FP, rule: 'rule5', notice: 'x' });
    const lift = M.actionBody('unban', { fp: FP, notice: M.noticeFor('unban', {}) });
    return ban.ok && ban.action === 'ban' && ban.body.days === 0 && ban.body.report === 7 && ban.body.reason === 'Rule 2 (nothing that puts children at risk)'
      && /for good/.test(notice) && /contact@example\.test/.test(notice) && !/NCMEC|police|report/i.test(notice)
      && lim.ok && lim.action === 'limit' && lim.body.days === 7 && /Filtered/.test(lim.body.notice) && !('report' in lim.body)
      && warn.ok && warn.action === 'warn' && !('days' in warn.body) && lift.ok && lift.action === 'unban' && lift.body.reason === 'Lifted'
      && !M.actionBody('warn', { fp: 'short', notice: 'x' }).ok && !M.actionBody('warn', { fp: FP, notice: '  ' }).ok && !M.actionBody('warn', { fp: FP, notice: 'x'.repeat(2001) }).ok
      && !M.actionBody('delete', { fp: FP, notice: 'x' }).ok && M.ACTIONS.ban30.days === 30 && M.noticeFor('ban30', { rule: 'rule3' }).includes('30 days');
  });

  T('moderation: closing a report, past actions in words, and whether sealed evidence can be read', () => {
    const at = t => 'T' + t;
    return M.resolveBody('actioned', 5).ok && M.resolveBody('dismissed', 5).body.state === 'dismissed' && !M.resolveBody('deleted', 5).ok && !M.resolveBody('abuse', 0).ok
      && M.actionLine({ what: 'ban', since: 1, until: null, reason: 'Rule 2', by: 'abcdefghijkl' }, at) === 'Banned for good, on T1: Rule 2 (by key abcdefgh)'
      && M.actionLine({ what: 'limit', since: 1, until: 9, reason: '' }, at) === 'Limited until T9, on T1'
      && !M.evidenceState({ reportKey: null }).on && /REPORT_KEY/.test(M.evidenceState({}).text) && M.evidenceState({ reportKey: 'a'.repeat(43) }).on;
  });

  T('moderation: erasing a player under 13 names the key twice, under the age rule', () => {
    const e = M.eraseBody(FP, 12), bare = M.eraseBody(FP);
    return e.ok && e.body.fp === FP && e.body.confirm === FP && e.body.report === 12 && e.body.reason === 'The age rule (13 or older)' && bare.ok && !('report' in bare.body) && !M.eraseBody('short').ok;
  });
})(window.PantheonTest);
