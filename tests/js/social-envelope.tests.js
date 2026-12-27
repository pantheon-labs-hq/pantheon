// Tests for the social envelope's format (app/js/engine/social-envelope.js, social step 1): the byte layouts against
// the independent vectors (tools/make-social-vectors.py), padding at each boundary, parts, the shape checks, the
// kinds' allow lists and share bundles. Made-up data only.
'use strict';

(function (T) {
  const E = window.PantheonEnvelope, C = window.PantheonSocialCodes, V = window.PantheonSocialVectors;
  const hex = b => Array.from(b, x => ('0' + x.toString(16)).slice(-2)).join('');
  const NOW = 1766000000000 + 60000;

  T('social envelope: header and additional-data bytes are laid out exactly as the independent program lays them out', () => {
    for (const name of ['seal1', 'seal2a', 'seal2b', 'scope1']) {
      if (hex(E.headerBytes(V[name].env)) !== V[name].header) return name + ' header';
      if (hex(E.aadBytes(V[name].env)) !== V[name].aad) return name + ' aad';
    }
    return hex(E.headerBytes(V.open1.env)) === V.open1.header && hex(E.scopeSignedBytes(V.scope1.env, new Uint8Array(0))).length > 0;
  });

  T('social envelope: device list, key card, retirement and kit header bytes match the independent program', () => {
    const k = V.kit1.file;
    return hex(E.deviceListBytes(V.dlist1.json)) === V.dlist1.bytes && hex(E.retireBytes({ id: V.card1.json.id, made: 1766000000000 })) === V.retire1.bytes
      && hex(E.kitHeaderBytes(k)) === V.kit1.header && E.checkDeviceList(V.dlist1.json) && E.checkCard(V.card1.json) && E.checkKit(k);
  });

  T('social envelope: padding steps at 512, 2 KiB and on; 508 bytes fill the first step, 509 go to the next; unpad refuses a changed pad', () => {
    const p0 = E.pad(new Uint8Array(0)), p508 = E.pad(new Uint8Array(508).fill(1)), p509 = E.pad(new Uint8Array(509).fill(1));
    const bad = p0.slice(); bad[100] = 1;
    const tooLong = p0.slice(); tooLong[3] = 255; tooLong[2] = 255;
    let threw = false; try { E.pad(new Uint8Array(E.MAX_CONTENT + 1)); } catch (e) { threw = true; }
    return p0.length === V.pad.len0 && p508.length === V.pad.len508 && p509.length === V.pad.len509 && E.unpad(p508).length === 508 && E.unpad(p509).every(x => x === 1)
      && E.unpad(bad) === null && E.unpad(tooLong) === null && E.unpad(new Uint8Array(100)) === null && threw && E.pad(new Uint8Array(E.MAX_CONTENT)).length === 458752;
  });

  T('social envelope: parts split and join back; a missing, doubled or stranger part is refused', () => {
    const bytes = new Uint8Array(200).map((_, i) => i), parts = E.split(bytes, 64), set = C.b64u(new Uint8Array(16).fill(9));
    const data = parts.map((b, i) => ({ set, i, n: parts.length, b: C.b64u(b) }));
    const back = E.join(data.slice().reverse());
    return parts.length === 4 && back.ok && E.sameBytes(back.bytes, bytes) && !E.join(data.slice(1)).ok && !E.join(data.concat([data[0]])).ok
      && !E.join(data.map((d, i) => (i === 2 ? Object.assign({}, d, { set: C.b64u(new Uint8Array(16)) }) : d))).ok;
  });

  T('social envelope: the vectors\' envelopes pass the shape check; an unknown field, a wrong size, a strange class or a time 10 minutes ahead is refused', () => {
    const s = V.seal1.env, ok = ['seal1', 'seal2a', 'scope1', 'open1'].every(n => E.checkShape(V[n].env, NOW).ok);
    const tweak = o => Object.assign({}, s, o);
    return ok && !E.checkShape(tweak({ extra: 1 }), NOW).ok && !E.checkShape(tweak({ to: C.b64u(new Uint8Array(31)) }), NOW).ok && !E.checkShape(tweak({ cls: 'chat' }), NOW).ok
      && !E.checkShape(tweak({ p: 'PNV2' }), NOW).ok && !E.checkShape(tweak({ t: NOW + 11 * 60000 }), NOW).ok && E.checkShape(tweak({ t: NOW + 9 * 60000 }), NOW).ok
      && !E.checkShape(tweak({ ct: s.ct.slice(0, -4) }), NOW).ok && !E.checkShape(tweak({ ep: 2 }), NOW).ok && !E.checkShape(tweak({ prev: C.b64u(new Uint8Array(16)) }), NOW).ok
      && !E.checkShape(Object.assign({}, V.scope1.env, { ep: 0 }), NOW).ok && !E.checkShape(Object.assign({}, V.open1.env, { sig: '' }), NOW).ok && !E.checkShape(null).ok;
  });

  T('social envelope: content keeps only its kind\'s fields; a bad shape is refused; an unknown kind is kept but not shown', () => {
    const k = E.readContent(E.contentBytes('scope.key', { scope: C.b64u(new Uint8Array(16)), label: 'acct.arsenal', epoch: 2, key: C.b64u(new Uint8Array(32)), skPub: C.b64u(new Uint8Array(32)), from: 5, extra: 'x' }));
    const bad = E.readContent(E.contentBytes('scope.key', { scope: 'x', label: 'acct.arsenal', epoch: 2 }));
    const unknown = E.readContent(E.contentBytes('future.kind', { where: 'Mot' }));   // (step 2: "presence" is a kind now)
    const notJson = E.readContent(E.utf8('{nope'));
    return k.ok && k.known && k.data.epoch === 2 && !('extra' in k.data) && !bad.ok && unknown.ok && !unknown.known && unknown.data === null && !notJson.ok;
  });

  T('social envelope: a share bundle is read back with its card; a bad card, too many pieces or another format is refused; broken pieces are counted', () => {
    const text = E.bundleText(V.card1.json, [V.seal1.env, V.open1.env, { p: 'PNV1' }]), r = E.readBundle(text, NOW);
    const many = E.bundleText(V.card1.json, new Array(2001).fill(V.seal1.env));
    return r.ok && r.envs.length === 2 && r.bad === 1 && r.card.name === 'Kai#123' && !E.readBundle(E.bundleText({ p: 'PNKC1' }, []), NOW).ok && !E.readBundle(many, NOW).ok
      && !E.readBundle('{"p":"PANACCT1"}', NOW).ok && !E.readBundle('', NOW).ok;
  });

  T('social envelope: a device list with a doubled device, nine devices or an extra field is refused', () => {
    const dl = V.dlist1.json, d0 = dl.devs[0];
    return !E.checkDeviceList(Object.assign({}, dl, { devs: [d0, d0] })) && !E.checkDeviceList(Object.assign({}, dl, { devs: new Array(9).fill(0).map((_, i) => Object.assign({}, d0, { k: C.b64u(new Uint8Array(32).fill(i)) })) }))
      && !E.checkDeviceList(Object.assign({}, dl, { note: 1 })) && !E.checkCard(Object.assign({}, V.card1.json, { name: 'x'.repeat(41) }));
  });

  T('social envelope: deflate-raw and back gives the same bytes', () => {
    const bytes = E.utf8(JSON.stringify({ Suits: new Array(200).fill({ ItemType: '/Made/Up/FrameA', XP: 900000 }) }));
    return E.deflate(bytes).then(z => E.inflate(z).then(back => z.length < bytes.length / 5 && E.sameBytes(back, bytes)));
  });

  T('social envelope: 440 KB that unpack to 430 MB are refused as soon as they pass the limit; what fits just so is not', async () => {
    const most = 1024 * 1024, z = await E.deflate(new Uint8Array(430 * most)), fits = await E.deflate(new Uint8Array(most));
    let said = '', standard = '';
    try { await E.inflate(z, most); } catch (e) { said = e.message; }
    try { await E.inflate(z); } catch (e) { standard = e.message; }
    return z.length <= E.MAX_CONTENT && /more than Pantheon takes/.test(said) && said === standard && (await E.inflate(fits, most)).length === most && E.MAX_UNPACKED >= 32 * most;
  });

  T('social envelope: a kind no Pantheon has is left unread, whatever its name; it never stops the reading', () =>
    ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'made.up'].every(k => { const r = E.readContent(E.utf8(JSON.stringify({ k, kv: 1, d: {} }))); return r.ok && r.known === false && r.data === null; }));
})(window.PantheonTest);
