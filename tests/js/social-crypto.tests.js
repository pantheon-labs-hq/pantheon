// Tests for the social identity's crypto (app/js/engine/social-crypto.js, social step 1) through the browser's own
// WebCrypto: the RFC values, then every vector of the independent program (tools/make-social-vectors.py) byte for
// byte, then what must be refused, deniability, and making and restoring an identity. RFC test keys and made-up
// names only. Each test returns a promise (WebCrypto is async); the harness waits for them.
'use strict';

(function (T) {
  const S = window.PantheonSocialCrypto, E = window.PantheonEnvelope, C = window.PantheonSocialCodes, V = window.PantheonSocialVectors;
  const K = V.keys, h = S.fromHex, hex = S.hex, sub = crypto.subtle;
  const ed = seed => S.edPkcs8FromSeed(h(seed)), x = seed => S.xPkcs8FromSeed(h(seed));
  const NOW = 1766000000000 + 60000;
  const sorted = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));   // (the vector file sorts its keys)
  const same = (a, b) => sorted(a) === sorted(b);
  const kaiBoxes = () => [{ pkcs8: x(K.boxA), pub: C.b64u(h(K.boxAPub)) }];
  const anaBoxes = () => [{ pkcs8: x(K.boxB), pub: C.b64u(h(K.boxBPub)) }];

  T('social crypto: Edge\'s WebCrypto gives the RFC values (Ed25519 8032 test 1, X25519 7748 6.1, HKDF 5869 A.1)', async () => {
    const sig = await S.sign(ed(K.rec), new Uint8Array(0));
    const shared = await S.dh(x(K.boxA), h(K.boxBPub));
    const ikm = await sub.importKey('raw', new Uint8Array(22).fill(11), 'HKDF', false, ['deriveBits']);
    const okm = new Uint8Array(await sub.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: h('000102030405060708090a0b0c'), info: h('f0f1f2f3f4f5f6f7f8f9') }, ikm, 42 * 8));
    return hex(sig) === 'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b'
      && hex(shared) === '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742'
      && hex(okm) === '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865';
  });

  T('social crypto: fingerprints and friend codes from the vectors\' public keys', async () => {
    for (const c of V.codes) if (hex(await S.fingerprint(h(c.pub))) !== c.fingerprint || C.friendCode(await S.fingerprint(h(c.pub))) !== c.code) return c.code;
    return true;
  });

  T('social crypto: the device list, key card and retirement notice are signed exactly as the vectors, and check', async () => {
    const dl = await S.signDeviceList(Object.assign({}, V.dlist1.json, { sig: undefined }), ed(K.rec));
    const card = await S.signCard(Object.assign({}, V.card1.json), ed(K.dev));
    const rt = await S.signRetire(C.b64u(h(K.recPub)), 1766000000000, ed(K.rec));
    return dl.sig === V.dlist1.json.sig && card.sig === V.card1.json.sig && rt.sig === C.b64u(h(V.retire1.sig)) && (await S.verifyCard(V.card1.json)).ok
      && (await S.verifyDeviceList(V.dlist1.json)).ok && await S.verifyRetire(rt);
  });

  T('social crypto: a changed card, a card from a device not in the list, or a list not signed by the identity is refused', async () => {
    const c = V.card1.json, other = C.b64u(h(K.senderPub));
    const renamed = Object.assign({}, c, { name: 'Kai#124' });
    const strangerDev = await S.signCard(Object.assign({}, c, { dev: other }), ed(K.sender));
    const badList = Object.assign({}, c, { dl: await S.signDeviceList(Object.assign({}, c.dl, { seq: 2 }), ed(K.sender)) });
    const r = await Promise.all([S.verifyCard(renamed), S.verifyCard(strangerDev), S.verifyCard(badList), S.verifyCard(Object.assign({}, c, { seq: 0 }))]);
    return r.every(x => !x.ok) && /device that is not/.test(r[1].error) && /device list/.test(r[2].error);
  });

  T('social crypto: sealed envelopes come out byte for byte as the vectors (10 bytes, and both sides of the 512 step), and Ana opens them', async () => {
    for (const name of ['seal1', 'seal2a', 'seal2b']) {
      const v = V[name], content = h(v.content), padded = E.pad(content);
      const env = await S.seal({ padded, from: h(K.recPub), myBox: kaiBoxes()[0], toBox: h(K.boxBPub), t: v.env.t, id: h('11'.repeat(16)), iv: h('22'.repeat(12)), eph: { pkcs8: x(K.eph), pub: h(K.ephPub) } });
      if (!same(env, v.env) || padded.length !== v.paddedLen) return name + ' differs';
      const o = await S.openSeal(E.checkShape(env, NOW).env, anaBoxes());
      if (!o.ok || !E.sameBytes(E.unpad(o.padded), content)) return name + ' does not open';
    }
    return true;
  });

  T('social crypto: a scope envelope matches the vector (epoch 3, sender key) and opens for a reader holding that epoch', async () => {
    const v = V.scope1, env = await S.scopeSeal({ padded: E.pad(h(v.content)), from: h(K.recPub), scopeId: h(v.scopeId), epoch: 3, scopeKey: h(v.scopeKey),
      sender: { pkcs8: ed(K.sender), pub: h(K.senderPub) }, t: v.env.t, id: h('55'.repeat(16)), iv: h('66'.repeat(12)) });
    const o = await S.openScope(E.checkShape(env, NOW).env, [{ epoch: 3, key: h(v.scopeKey), skPub: h(K.senderPub) }]);
    const old = await S.openScope(E.checkShape(env, NOW).env, [{ epoch: 2, key: h(v.scopeKey), skPub: h(K.senderPub) }]);
    return same(env, v.env) && o.ok && E.sameBytes(E.unpad(o.padded), h(v.content)) && !old.ok;
  });

  T('social crypto: an open envelope matches the vector (header, body hash, hash id, device signature) and checks', async () => {
    const v = V.open1, env = await S.openSign({ padded: E.pad(h(v.content)), from: h(K.recPub), dev: { pkcs8: ed(K.dev), pub: h(K.devPub) }, t: v.env.t });
    return same(env, v.env) && hex(C.fromB64u(env.id)) === v.id && (await S.verifyOpen(E.checkShape(env, NOW).env)).ok;
  });

  T('social crypto: the recovery kit matches the vector, opens with its code, and refuses a wrong code or a changed byte', async () => {
    const v = V.kit1, body = JSON.parse(E.fromUtf8(h(v.body)));
    const kit = await S.makeKit(body, h(v.code), 1766000000000, h(K.recPub), { salt: h('77'.repeat(16)), iv: h('88'.repeat(12)) });
    const o = await S.openKit(kit, h(v.code)), wrong = await S.openKit(kit, h('a4'.repeat(20)));
    const changed = await S.openKit(Object.assign({}, kit, { made: kit.made + 1 }), h(v.code));
    return same(kit, v.file) && o.ok && o.body.name === 'Kai#123' && !wrong.ok && /code/.test(wrong.error) && !changed.ok && !(await S.openKit({ p: 'PNKIT1' }, h(v.code))).ok;
  });

  T('social crypto: changed ciphertext, recipient, time, sender box or signature, the wrong reader, and an all-zero key are all refused', async () => {
    const s = V.seal1.env, sc = V.scope1.env, flip = t => { const b = C.fromB64u(t); b[b.length - 1] ^= 1; return C.b64u(b); };
    const sealTries = [{ ct: flip(s.ct) }, { t: s.t + 1 }, { fbox: C.b64u(h(K.senderPub)) }, { eph: flip(s.eph) }];
    for (const tw of sealTries) if ((await S.openSeal(E.checkShape(Object.assign({}, s, tw), NOW).env, anaBoxes())).ok) return 'opened ' + Object.keys(tw)[0];
    if ((await S.openSeal(E.checkShape(Object.assign({}, s, { to: C.b64u(h(K.boxAPub)) }), NOW).env, kaiBoxes())).ok) return 'opened by Kai himself as recipient';
    if ((await S.openSeal(E.checkShape(s, NOW).env, kaiBoxes())).ok) return 'opened by the wrong reader';
    const held = [{ epoch: 3, key: h(V.scope1.scopeKey), skPub: h(K.senderPub) }];
    for (const tw of [{ ct: flip(sc.ct) }, { sig: flip(sc.sig) }, { t: sc.t + 1 }]) if ((await S.openScope(E.checkShape(Object.assign({}, sc, tw), NOW).env, held)).ok) return 'scope opened ' + Object.keys(tw)[0];
    const o = V.open1.env;
    if ((await S.verifyOpen(E.checkShape(Object.assign({}, o, { t: o.t + 1 }), NOW).env)).ok) return 'open checked after a change';
    let zero = false; try { await S.dh(x(K.boxA), new Uint8Array(32)); } catch (e) { zero = true; }
    return zero;
  });

  T('social crypto: a reader holding a scope key cannot make an envelope in that scope that checks (the sender key stops it)', async () => {
    const v = V.scope1, held = [{ epoch: 3, key: h(v.scopeKey), skPub: h(K.senderPub) }];
    const forged = await S.scopeSeal({ padded: E.pad(E.utf8('{"k":"acct.part"}')), from: h(K.recPub), scopeId: h(v.scopeId), epoch: 3, scopeKey: h(v.scopeKey),
      sender: { pkcs8: ed(K.dev), pub: h(K.devPub) }, t: v.env.t });
    const sameSk = Object.assign({}, forged, { sk: v.env.sk });   // pretending to be the owner's sender key
    return !(await S.openScope(E.checkShape(forged, NOW).env, held)).ok && !(await S.openScope(E.checkShape(sameSk, NOW).env, held)).ok;
  });

  T('social crypto: a sealed envelope is deniable: Ana can make one "from Kai" that opens just the same, so it proves nothing to anyone else', async () => {
    // Ana holds her box key and Kai's box public key: X25519(Ana, Kai) is the same secret as X25519(Kai, Ana).
    const id = h('99'.repeat(16)), iv = h('aa'.repeat(12)), eph = await S.newKeyPair('X25519');
    const env = { p: 'PNV1', id, from: h(K.recPub), cls: 'seal', to: h(K.boxBPub), fbox: h(K.boxAPub), eph: eph.pub, ep: 0, slot: new Uint8Array(0), t: NOW, exp: 0, z: '', iv };
    const ikm = E.concat(await S.dh(eph.pkcs8, h(K.boxBPub)), await S.dh(x(K.boxB), h(K.boxAPub)));
    const base = await sub.importKey('raw', ikm, 'HKDF', false, ['deriveKey']);
    const key = await sub.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: id, info: E.concat(E.utf8('pantheon/v1/seal'), env.eph, env.fbox, env.to) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    env.ct = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv, additionalData: E.aadBytes(env), tagLength: 128 }, key, E.pad(E.utf8('made by Ana'))));
    const json = E.toJson(env), o = await S.openSeal(E.checkShape(json, NOW).env, anaBoxes());
    return o.ok && E.fromUtf8(E.unpad(o.padded)) === 'made by Ana' && json.sig === '';
  });

  T('social crypto: a new identity checks, its kit opens, and a restore keeps the code with a new device and higher numbers; the old device is gone', async () => {
    const made = await S.makeIdentity({ name: 'Kai#123', now: NOW, label: 'Desk' });
    const code = new Uint8Array(20).fill(3), body = S.kitBody(made.vault, 'Kai#123', { list: [] });
    const kit = await S.makeKit(body, code, NOW, made.vault.rec.pub), opened = await S.openKit(kit, code);
    const r = await S.restore(opened.body, { now: NOW + 1000, label: 'Laptop', cardSeq: made.card.seq });
    const fp1 = C.friendCode(await S.fingerprint(made.card.id)), fp2 = C.friendCode(await S.fingerprint(r.card.id));
    return (await S.verifyCard(made.card)).ok && (await S.verifyCard(r.card)).ok && fp1 === fp2 && r.card.dl.seq === Math.floor((NOW + 1000) / 60000) && r.card.seq === r.card.dl.seq && r.card.dl.devs.length === 1
      && r.card.dl.devs[0].k !== made.card.dev && r.vault.rec === null && r.vault.restoredAt === NOW + 1000 && made.vault.rec.pub === made.card.id && await S.verifyRetire(made.vault.retire);
  });

  T('social crypto: keys taken into memory cannot be exported again; open() reads a sealed scope key from a friend end to end', async () => {
    const kai = await S.makeIdentity({ name: 'Kai#123', now: NOW }), ana = await S.makeIdentity({ name: 'Ana#456', now: NOW });
    const ring = await S.keyring(ana.vault), kring = await S.keyring(kai.vault);
    let threw = false; try { await sub.exportKey('pkcs8', ring.dev.priv); } catch (e) { threw = true; }
    const ep = await S.newScopeEpoch(1, NOW);
    const p = await S.packContent('scope.key', { scope: C.b64u(new Uint8Array(16).fill(1)), label: 'acct.arsenal', epoch: 1, key: ep.key, skPub: ep.sk.pub, from: NOW });
    const env = await S.seal({ padded: p.padded, from: kai.card.id, myBox: kring.boxes[0], toBox: ana.card.box, t: NOW });
    const got = await S.open(env, ring, id => (id === kai.card.id ? kai.card : null), NOW);
    const noCard = await S.open(env, ring, () => null, NOW);
    return threw && got.ok && got.kind === 'scope.key' && got.data.label === 'acct.arsenal' && got.from === kai.card.id && !noCard.ok;
  });
})(window.PantheonTest);
