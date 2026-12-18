// Tests for the social identity's text forms (app/js/engine/social-codes.js, social step 1): friend codes from the
// independent vectors (tools/make-social-vectors.py), every one-character typo caught, the forgiving reading,
// base64url, recovery codes and friend links. Made-up keys and names only.
'use strict';

(function (T) {
  const C = window.PantheonSocialCodes, V = window.PantheonSocialVectors;
  const hex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));

  T('social codes: the five friend codes match the independent program\'s, check symbol included', () =>
    V.codes.length === 5 && V.codes.every(c => C.friendCode(hex(c.fingerprint)) === c.code));

  T('social codes: a code is read back however it is typed (case, spaces, dashes, O for 0, I or L for 1)', () => {
    const code = V.codes[0].code, body = code.slice(5).replace(/-/g, '');
    const messy = ' pnth ' + body.toLowerCase().replace(/0/g, 'o').replace(/1/g, 'l').match(/.{1,3}/g).join(' - ') + ' ';
    return C.readCode(messy).ok && C.readCode(messy).code === code && C.readCode(body).code === code && C.codeMatches(messy, hex(V.codes[0].fingerprint))
      && !C.codeMatches(code, hex(V.codes[1].fingerprint));
  });

  T('social codes: every single-character change and every swap of two neighbours among its 15 code characters is caught', () => {
    for (const v of V.codes) {
      const body = v.code.slice(5).replace(/-/g, '');
      for (let i = 0; i < 16; i++) {
        for (const ch of C.B32 + '*~$=U') {
          if (ch === body[i]) continue;
          const typo = body.slice(0, i) + ch + body.slice(i + 1);
          if (C.readCode(typo).ok) return 'missed ' + typo;
        }
        if (i < 14 && body[i] !== body[i + 1]) {   // (swaps inside the 15 code characters; the check symbol is not a digit of the number)
          const swap = body.slice(0, i) + body[i + 1] + body[i] + body.slice(i + 2);
          if (C.readCode(swap).ok) return 'missed swap ' + swap;
        }
      }
    }
    return true;
  });

  T('social codes: a short, long or strange code is refused with a plain message', () => {
    const r1 = C.readCode('PNTH-1234'), r2 = C.readCode(''), r3 = C.readCode('PNTH-' + 'U'.repeat(16));
    return !r1.ok && /16 letters/.test(r1.error) && !r2.ok && !r3.ok && /never use/.test(r3.error);
  });

  T('social codes: base64url both ways for every length, and strict about what it reads', () => {
    for (let n = 0; n < 40; n++) {
      const b = new Uint8Array(n).map((_, i) => (i * 73 + n) & 255), t = C.b64u(b), back = C.fromB64u(t);
      if (/[+/=]/.test(t) || !back || back.length !== n || back.some((x, i) => x !== b[i])) return 'length ' + n;
    }
    return C.b64u(hex('fbff')) === '-_8' && C.fromB64u('ab=') === null && C.fromB64u('a+b/') === null && C.fromB64u('A') === null && C.fromB64u('AQ') !== null && C.fromB64u('AQ')[0] === 1 && C.fromB64u('AF') === null;
  });

  T('social codes: a recovery code is 32 characters in 8 groups and reads back to the same 20 bytes, typos in case or O/0 forgiven', () => {
    const bytes = hex(V.kit1.code), text = C.recoveryCodeText(bytes), back = C.readRecoveryCode(text.toLowerCase().replace(/0/g, 'o'));
    return /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/.test(text) && back.ok && back.bytes.every((x, i) => x === bytes[i])
      && !C.readRecoveryCode(text.slice(0, -1)).ok && !C.readRecoveryCode(text.slice(0, -1) + 'U').ok;
  });

  T('social codes: a friend link is made and read back; a cut or changed link, another scheme or a strange invite is refused', () => {
    const card = V.card1.json, link = C.linkText(card, C.b64u(new Uint8Array(16).fill(7)), 1766600000000), r = C.readLink('  ' + link + '\n');
    const cut = link.slice(0, -7), changed = link.slice(0, 40) + (link[40] === 'A' ? 'B' : 'A') + link.slice(41);
    const badToken = C.linkText(card, 'abc', 0);
    return r.ok && r.card.name === 'Kai#123' && r.card.sig === card.sig && r.expires === 1766600000000 && C.LINK_PATTERN.test(link)
      && !C.readLink(cut).ok && (!C.readLink(changed).ok || C.readLink(changed).card.sig !== card.sig || JSON.stringify(C.readLink(changed).card) !== JSON.stringify(card))
      && !C.readLink('https://example.com/friend/1/abc').ok && !C.readLink(badToken).ok && !C.LINK_PATTERN.test(link + '&calc') && !C.LINK_PATTERN.test('pantheon://friend/1/"a b"');
  });

  T('social codes: the full check is 64 hex characters in 16 groups', () => /^([0-9A-F]{4} ){15}[0-9A-F]{4}$/.test(C.fullCheck(hex(V.codes[0].fingerprint))));
})(window.PantheonTest);
