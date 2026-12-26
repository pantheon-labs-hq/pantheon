// Tests for the code of conduct and friend requests (app/js/engine/social-requests.js, social step 2, pieces 1 and 3):
// the rules' version, the request lists, and opening a request from someone with no card on this PC. Made-up players
// (Ana, Kai, Eve), keys made fresh each run. The whole flow between players over a made-up relay is in
// tests/js/requests-flow.node.js.
'use strict';

(function (T) {
  const Q = window.PantheonRequests, S = window.PantheonSocialCrypto, E = window.PantheonEnvelope, C = window.PantheonSocialCodes;
  const NOW = Date.now(), DAY = 24 * 3600 * 1000;
  const player = async name => { const m = await S.makeIdentity({ name, now: NOW, label: name + ' PC' }); return { card: m.card, vault: m.vault, ring: await S.keyring(m.vault) }; };
  const sealTo = async (from, to, kind, data, o) => {
    const p = await S.packContent(kind, data);
    return S.seal(Object.assign({ padded: p.padded, z: p.z, from: from.card.id, myBox: from.ring.boxes[0], toBox: to.card.box, t: NOW }, o || {}));
  };

  T('requests: the rules are five, final (no draft mark), agreed only for their own version', () =>
    !('draft' in Q.CONDUCT) && Q.CONDUCT.rules.length === 5 && Q.CONDUCT.v === 1
    && Q.conductAgreed({ conduct: { v: 1, at: NOW } }) && !Q.conductAgreed({ conduct: { v: 0, at: NOW } }) && !Q.conductAgreed({ conduct: { v: 1 } })
    && !Q.conductAgreed({}) && !Q.conductAgreed(null));

  T('requests: a note is one line of at most 140 characters, without control or direction characters', () =>
    Q.cleanNote('  hi\n\tthere \u202eevil\u202c ') === 'hi there evil' && Q.cleanNote('x'.repeat(300)).length === 140 && Q.cleanNote(null) === '');

  T('requests: one request per person a week, the newest request kept, both lists lapse after 30 days', () => {
    const card = { id: 'K1', name: 'Kai' };
    const a = Q.addOut(null, card, NOW, 'e1'), b = Q.addOut(a.r, card, NOW + DAY, 'e2'), c = Q.addOut(a.r, card, NOW + 8 * DAY, 'e3');
    const req = t => ({ from: 'A1', card: { id: 'A1', name: 'Ana' }, note: 'hi', id: 'x' + t, t });
    const i1 = Q.addIn(null, req(5), NOW), i2 = Q.addIn(i1.r, req(4), NOW), i3 = Q.addIn(i1.r, req(9), NOW);
    return a.status === 'asked' && b.status === 'again_soon' && b.until === NOW + 7 * DAY && c.status === 'asked' && c.r.out.length === 1 && c.r.out[0].env === 'e3'
      && i1.status === 'new' && i2.status === 'older' && i3.status === 'again' && i3.r.in.length === 1 && i3.r.in[0].t === 9
      && Q.expire(c.r, NOW + 8 * DAY + 30 * DAY).out.length === 0 && Q.expire(i1.r, NOW + 29 * DAY).in.length === 1
      && Q.dropIn(i1.r, 'A1').in.length === 0 && Q.findOut(a.r, 'K1').name === 'Kai' && Q.findIn(a.r, 'K1') === null;
  });

  T('requests: a request opens without the sender\'s card, and carries their checked card and note', async () => {
    const ana = await player('Ana'), kai = await player('Kai');
    const env = await sealTo(ana, kai, 'req', Q.reqData(ana.card, 'met on a\nradshare'));
    const q = await Q.openRequest(env, kai.ring, NOW);
    const plain = await S.open(env, kai.ring, () => null, NOW);   // the friends' path refuses it: no card held
    return q.ok && q.from === ana.card.id && q.card.name === 'Ana' && q.note === 'met on a radshare' && q.t === NOW && !plain.ok;
  });

  T('requests: a request with someone else\'s card, another box key, another kind or for another player is refused', async () => {
    const ana = await player('Ana'), kai = await player('Kai'), eve = await player('Eve');
    const stolen = await Q.openRequest(await sealTo(eve, kai, 'req', Q.reqData(ana.card)), kai.ring, NOW);
    const otherBox = await S.newKeyPair('X25519'), boxed = Object.assign({}, eve, { ring: Object.assign({}, eve.ring, { boxes: [{ pub: C.b64u(otherBox.pub), pkcs8: otherBox.pkcs8 }] }) });
    const wrongBox = await Q.openRequest(await sealTo(boxed, kai, 'req', Q.reqData(eve.card)), kai.ring, NOW);
    const notReq = await Q.openRequest(await sealTo(eve, kai, 'acct.stats', { stats: {} }), kai.ring, NOW);
    const notMine = await Q.openRequest(await sealTo(eve, ana, 'req', Q.reqData(eve.card)), kai.ring, NOW);
    const changed = Object.assign({}, eve.card, { name: 'Ana' });
    const forged = await Q.openRequest(await sealTo(eve, kai, 'req', Q.reqData(changed)), kai.ring, NOW);
    const expired = await Q.openRequest(await sealTo(eve, kai, 'req', Q.reqData(eve.card), { exp: NOW - 1 }), kai.ring, NOW);
    return !stolen.ok && /someone else/.test(stolen.error) && !wrongBox.ok && /box key/.test(wrongBox.error) && !notReq.ok && notReq.error === 'not a request'
      && !notMine.ok && !forged.ok && /does not check/.test(forged.error) && !expired.ok;
  });

  T('requests: a stranger\'s packed request that unpacks to far more than a request holds is refused; a small packed one opens', async () => {
    const kai = await player('Kai'), eve = await player('Eve');
    const send = async extra => {
      const p = await S.packContent('req', Object.assign(Q.reqData(eve.card), extra), { compress: true });
      return Q.openRequest(await S.seal({ padded: p.padded, z: p.z, from: eve.card.id, myBox: eve.ring.boxes[0], toBox: kai.card.box, t: NOW }), kai.ring, NOW);
    };
    const big = await send({ more: ' '.repeat(E.MAX_UNPACKED_STRANGER) }), small = await send({ more: 'x' });
    return !big.ok && big.error === 'the content does not unpack' && small.ok && small.from === eve.card.id;
  });

  T('requests: the three new kinds check their fields (a note over 140 characters refuses the request)', async () => {
    const ok = E.readContent(E.contentBytes('req', { card: { id: 'x' }, note: 'hi', extra: 1 }));
    const long = E.readContent(E.contentBytes('req', { card: { id: 'x' }, note: 'x'.repeat(141) }));
    const answer = E.readContent(E.contentBytes('req.ok', { card: { id: 'x' } })), cancel = E.readContent(E.contentBytes('req.cancel', {}));
    return ok.ok && ok.known && ok.data.note === 'hi' && !('extra' in ok.data) && !long.ok && answer.ok && answer.known && cancel.ok && cancel.known;
  });
  T('requests (piece 5): a whisper code is 6 digits, uniform (the top of the 32-bit range is drawn again)', () => {
    const seq = [4294967295, 4294000000, 123]; let i = 0;
    const codes = Array.from({ length: 200 }, () => Q.whisperCode());
    return Q.whisperCode(() => seq[i++]) === '000123' && i === 3 && codes.every(c => /^\d{6}$/.test(c)) && new Set(codes).size > 190;
  });

  T('requests (piece 5): three tries, spaces ignored, a closed check stays closed, and the line to whisper', async () => {
    const w = await Q.whisperNew(), wrong = w.code === '000000' ? '000001' : '000000';
    const a = await Q.whisperTry(w, '12a', NOW), b = await Q.whisperTry(w, wrong, NOW), c = await Q.whisperTry(b.check, wrong, NOW), d = await Q.whisperTry(c.check, wrong, NOW);
    const e = await Q.whisperTry(d.check, w.code, NOW), f = await Q.whisperTry(w, w.code.slice(0, 2) + ' ' + w.code.slice(2), NOW);
    return a.status === 'bad' && a.check.tries === 0 && b.status === 'wrong' && c.status === 'wrong' && d.status === 'closed' && e.status === 'closed'
      && f.status === 'ok' && f.check.at === NOW && w.commit === await Q.whisperCommit(w.code, w.id) && w.commit !== await Q.whisperCommit(w.code, (await Q.whisperNew()).id)
      && Q.whisperLine('Kai', '012345') === '/w Kai 012345' && Q.whisperLine(' Ka i\n', '1') === '/w Kai 1' && Q.whisperLine('', '1') === null;
  });

  T('requests (piece 5): a request carries the check\'s commitment, kept on the request; the name mark follows the card\'s name', async () => {
    const ana = await player('Ana'), kai = await player('Kai'), w = await Q.whisperNew();
    const q = await Q.openRequest(await sealTo(kai, ana, 'req', Q.reqData(kai.card, '', w)), ana.ring, NOW);
    const r = Q.addIn(null, q, NOW).r.in[0];
    const bad = E.readContent(E.contentBytes('req', { card: {}, check: { id: 'x', commit: 'y' } }));
    return q.ok && q.check.commit === w.commit && r.check.id === w.id && r.check.tries === 0 && !JSON.stringify(q).includes(w.code) && !bad.ok
      && Q.nameChecked({ name: 'Kai', nameCheck: { at: NOW, name: 'Kai' } }) && !Q.nameChecked({ name: 'Kai2', nameCheck: { at: NOW, name: 'Kai' } }) && !Q.nameChecked({ name: 'Kai' });
  });

  T('requests: a request keeps the relay\'s hash of its envelope (for a report), and only a real one', () => {
    const q = rh => ({ from: 'A1', card: { id: 'A1', name: 'Ana' }, note: 'hi', id: 'x1', t: 1, rh });
    const good = Q.addIn(null, q('ab'.repeat(32)), NOW).r.in[0], bad = Q.addIn(null, q('nope'), NOW).r.in[0], none = Q.addIn(null, q(undefined), NOW).r.in[0];
    return good.rh === 'ab'.repeat(32) && !('rh' in bad) && !('rh' in none);
  });
})(window.PantheonTest);
