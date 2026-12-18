"""Developer tool: makes tests/fixtures/social-vectors.json, the fixed answers the social engine tests check
(social step 1: friend codes, device lists, key cards, sealed / scope / open envelopes, recovery kits).

Asked: "Start step 1" (the owner). The answers must come from a program that is not the code under test, so this one
writes every algorithm out by hand from its RFC (Ed25519 RFC 8032, X25519 RFC 7748, HKDF RFC 5869, AES-GCM from
NIST SP 800-38D) with the Python 3 standard library only, and checks each against the RFC's own test values before
writing anything. Keys are the RFCs' published test keys and made-up bytes; names are made up. It reads nothing and
sends nothing anywhere; it refuses to write if any self-check fails. Run by hand (not shipped):

    py -3 -I tools/make-social-vectors.py

The byte layouts are the ones in app/js/engine/social-envelope.js (and the design notes, step 1, file 11).
"""
import hashlib
import hmac
import json
import os
import struct
import sys

# ---------------------------------------------------------------- Ed25519 (RFC 8032, section 6 reference code)
P = 2 ** 255 - 19
L = 2 ** 252 + 27742317777372353535851937790883648493
D = -121665 * pow(121666, P - 2, P) % P
SQRT_M1 = pow(2, (P - 1) // 4, P)


def _sha512(b):
    return hashlib.sha512(b).digest()


def _padd(a, b):
    x1, y1, z1, t1 = a
    x2, y2, z2, t2 = b
    A = (y1 - x1) * (y2 - x2) % P
    B = (y1 + x1) * (y2 + x2) % P
    C = t1 * 2 * D * t2 % P
    Dd = z1 * 2 * z2 % P
    E, F, G, H = B - A, Dd - C, Dd + C, B + A
    return (E * F % P, G * H % P, F * G % P, E * H % P)


def _pmul(s, pt):
    q = (0, 1, 1, 0)
    while s > 0:
        if s & 1:
            q = _padd(q, pt)
        pt = _padd(pt, pt)
        s >>= 1
    return q


def _pequal(a, b):
    x1, y1, z1, _ = a
    x2, y2, z2, _ = b
    return (x1 * z2 - x2 * z1) % P == 0 and (y1 * z2 - y2 * z1) % P == 0


def _recover_x(y, sign):
    if y >= P:
        return None
    x2 = (y * y - 1) * pow(D * y * y + 1, P - 2, P)
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (P + 3) // 8, P)
    if (x * x - x2) % P != 0:
        x = x * SQRT_M1 % P
    if (x * x - x2) % P != 0:
        return None
    if (x & 1) != sign:
        x = P - x
    return x


GY = 4 * pow(5, P - 2, P) % P
GX = _recover_x(GY, 0)
G = (GX, GY, 1, GX * GY % P)


def _pcompress(pt):
    x, y, z, _ = pt
    zi = pow(z, P - 2, P)
    x, y = x * zi % P, y * zi % P
    return int.to_bytes(y | ((x & 1) << 255), 32, 'little')


def _pdecompress(s):
    if len(s) != 32:
        return None
    y = int.from_bytes(s, 'little')
    sign = y >> 255
    y &= (1 << 255) - 1
    x = _recover_x(y, sign)
    return None if x is None else (x, y, 1, x * y % P)


def _secret_expand(secret):
    h = _sha512(secret)
    a = int.from_bytes(h[:32], 'little')
    a &= (1 << 254) - 8
    a |= 1 << 254
    return a, h[32:]


def ed_public(secret):
    a, _ = _secret_expand(secret)
    return _pcompress(_pmul(a, G))


def ed_sign(secret, msg):
    a, prefix = _secret_expand(secret)
    A = _pcompress(_pmul(a, G))
    r = int.from_bytes(_sha512(prefix + msg), 'little') % L
    Rs = _pcompress(_pmul(r, G))
    h = int.from_bytes(_sha512(Rs + A + msg), 'little') % L
    s = (r + h * a) % L
    return Rs + int.to_bytes(s, 32, 'little')


def ed_verify(public, msg, sig):
    A = _pdecompress(public)
    if A is None or len(sig) != 64:
        return False
    R = _pdecompress(sig[:32])
    if R is None:
        return False
    s = int.from_bytes(sig[32:], 'little')
    if s >= L:
        return False
    h = int.from_bytes(_sha512(sig[:32] + public + msg), 'little') % L
    return _pequal(_pmul(s, G), _padd(R, _pmul(h, A)))


# ---------------------------------------------------------------- X25519 (RFC 7748)
def _clamp(k):
    k = bytearray(k)
    k[0] &= 248
    k[31] &= 127
    k[31] |= 64
    return int.from_bytes(k, 'little')


def x25519(k, u):
    x1 = int.from_bytes(u, 'little') & ((1 << 255) - 1)
    k = _clamp(k)
    x2, z2, x3, z3, swap = 1, 0, x1, 1, 0
    for t in reversed(range(255)):
        kt = (k >> t) & 1
        swap ^= kt
        if swap:
            x2, x3, z2, z3 = x3, x2, z3, z2
        swap = kt
        A = (x2 + z2) % P
        AA = A * A % P
        B = (x2 - z2) % P
        BB = B * B % P
        E = (AA - BB) % P
        C = (x3 + z3) % P
        Dd = (x3 - z3) % P
        DA = Dd * A % P
        CB = C * B % P
        x3 = (DA + CB) ** 2 % P
        z3 = x1 * (DA - CB) ** 2 % P
        x2 = AA * BB % P
        z2 = E * (AA + 121665 * E) % P
    if swap:
        x2, x3, z2, z3 = x3, x2, z3, z2
    return int.to_bytes(x2 * pow(z2, P - 2, P) % P, 32, 'little')


def x_public(k):
    return x25519(k, int.to_bytes(9, 32, 'little'))


# ---------------------------------------------------------------- HKDF (RFC 5869) with SHA-256
def hkdf(ikm, salt, info, length):
    prk = hmac.new(salt or b'\0' * 32, ikm, hashlib.sha256).digest()
    out, t, i = b'', b'', 1
    while len(out) < length:
        t = hmac.new(prk, t + info + bytes([i]), hashlib.sha256).digest()
        out += t
        i += 1
    return out[:length]


# ---------------------------------------------------------------- AES-256 and GCM (FIPS 197, SP 800-38D)
def _xt(a):
    return ((a << 1) ^ 0x1B) & 0xFF if a & 0x80 else a << 1


SBOX = [0] * 256
_p, _q = 1, 1
while True:
    _p = _p ^ _xt(_p)
    _q ^= _q << 1
    _q ^= _q << 2
    _q ^= _q << 4
    _q &= 0xFF
    if _q & 0x80:
        _q ^= 0x09
    _x = _q ^ ((_q << 1) | (_q >> 7)) ^ ((_q << 2) | (_q >> 6)) ^ ((_q << 3) | (_q >> 5)) ^ ((_q << 4) | (_q >> 4))
    SBOX[_p] = (_x ^ 0x63) & 0xFF
    if _p == 1:
        break
SBOX[0] = 0x63


def _key_expand(key):
    nk, nr = 8, 14
    w = [list(key[4 * i:4 * i + 4]) for i in range(nk)]
    rcon = 1
    for i in range(nk, 4 * (nr + 1)):
        t = list(w[i - 1])
        if i % nk == 0:
            t = [SBOX[b] for b in t[1:] + t[:1]]
            t[0] ^= rcon
            rcon = _xt(rcon)
        elif i % nk == 4:
            t = [SBOX[b] for b in t]
        w.append([w[i - nk][j] ^ t[j] for j in range(4)])
    return [sum(w[4 * r:4 * r + 4], []) for r in range(nr + 1)]


def aes_block(rk, block):
    s = [block[i] ^ rk[0][i] for i in range(16)]
    for r in range(1, 15):
        s = [SBOX[b] for b in s]
        s = [s[(i + 4 * (i % 4)) % 16] for i in range(16)]   # shift rows (column-major state)
        if r != 14:
            n = []
            for c in range(4):
                a = s[4 * c:4 * c + 4]
                b = [_xt(x) for x in a]
                n += [b[0] ^ a[3] ^ a[2] ^ b[1] ^ a[1], b[1] ^ a[0] ^ a[3] ^ b[2] ^ a[2],
                      b[2] ^ a[1] ^ a[0] ^ b[3] ^ a[3], b[3] ^ a[2] ^ a[1] ^ b[0] ^ a[0]]
            s = n
        s = [s[i] ^ rk[r][i] for i in range(16)]
    return bytes(s)


def _gmul(x, y):
    R = 0xE1 << 120
    z, v = 0, x
    for i in range(127, -1, -1):
        if (y >> i) & 1:
            z ^= v
        v = (v >> 1) ^ R if v & 1 else v >> 1
    return z


def _ghash(h, aad, ct):
    def blocks(b):
        b = b + b'\0' * (-len(b) % 16)
        return [int.from_bytes(b[i:i + 16], 'big') for i in range(0, len(b), 16)]
    y = 0
    for blk in blocks(aad) + blocks(ct) + [(len(aad) * 8 << 64) | (len(ct) * 8)]:
        y = _gmul(y ^ blk, h)
    return y


def _gctr(rk, icb, data):
    out = bytearray()
    cb = int.from_bytes(icb, 'big')
    for i in range(0, len(data), 16):
        ks = aes_block(rk, int.to_bytes(cb, 16, 'big'))
        out += bytes(a ^ b for a, b in zip(data[i:i + 16], ks))
        cb = (cb & ~0xFFFFFFFF) | ((cb + 1) & 0xFFFFFFFF)
    return bytes(out)


def gcm_encrypt(key, iv, pt, aad):
    rk = _key_expand(key)
    h = int.from_bytes(aes_block(rk, b'\0' * 16), 'big')
    j0 = iv + b'\0\0\0\1'
    ct = _gctr(rk, (int.from_bytes(j0, 'big') + 1).to_bytes(16, 'big'), pt)
    tag = _gctr(rk, j0, _ghash(h, aad, ct).to_bytes(16, 'big'))
    return ct + tag


def gcm_decrypt(key, iv, ct_tag, aad):
    rk = _key_expand(key)
    h = int.from_bytes(aes_block(rk, b'\0' * 16), 'big')
    j0 = iv + b'\0\0\0\1'
    ct, tag = ct_tag[:-16], ct_tag[-16:]
    if not hmac.compare_digest(_gctr(rk, j0, _ghash(h, aad, ct).to_bytes(16, 'big')), tag):
        raise ValueError('tag')
    return _gctr(rk, (int.from_bytes(j0, 'big') + 1).to_bytes(16, 'big'), ct)


# ---------------------------------------------------------------- self-checks against the published values
def selfcheck():
    hx = bytes.fromhex
    # RFC 8032 7.1 test 1 and test 2
    sk1 = hx('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60')
    assert ed_public(sk1).hex() == 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a'
    assert ed_sign(sk1, b'').hex() == ('e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155'
                                       '5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b')
    sk2 = hx('4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb')
    assert ed_public(sk2).hex() == '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c'
    assert ed_sign(sk2, hx('72')).hex() == ('92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da'
                                            '085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00')
    assert ed_verify(ed_public(sk2), hx('72'), ed_sign(sk2, hx('72')))
    assert not ed_verify(ed_public(sk2), hx('73'), ed_sign(sk2, hx('72')))
    # RFC 7748 6.1
    a = hx('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a')
    b = hx('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb')
    assert x_public(a).hex() == '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a'
    assert x_public(b).hex() == 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f'
    assert x25519(a, x_public(b)).hex() == '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742'
    # RFC 5869 A.1
    assert hkdf(hx('0b' * 22), hx('000102030405060708090a0b0c'), hx('f0f1f2f3f4f5f6f7f8f9'), 42).hex() == (
        '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865')
    # AES-256 (FIPS 197 C.3) and GCM (the GCM spec's test case 16)
    assert aes_block(_key_expand(bytes(range(32))), hx('00112233445566778899aabbccddeeff')).hex() == '8ea2b7ca516745bfeafc49904b496089'
    k = hx('feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308')
    iv = hx('cafebabefacedbaddecaf888')
    pt = hx('d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525'
            'b16aedf5aa0de657ba637b39')
    aad = hx('feedfacedeadbeeffeedfacedeadbeefabaddad2')
    out = gcm_encrypt(k, iv, pt, aad)
    assert out.hex() == ('522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838'
                         'c5f61e6393ba7a0abcc9f662' '76fc6ece0f4e1768cddf8853bb2d551b')
    assert gcm_decrypt(k, iv, out, aad) == pt


# ---------------------------------------------------------------- Pantheon's layouts (as social-envelope.js)
def lp(b):
    return struct.pack('>I', len(b)) + b


def num(n):
    return str(int(n)).encode('ascii')


def u8(s):
    return s.encode('utf-8')


B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
CHECK = B32 + '*~$=U'


def crockford(b, n):
    v = int.from_bytes(b, 'big')
    total = len(b) * 8
    return ''.join(B32[(v >> (total - 5 * (i + 1))) & 31] for i in range(n))


def friend_code(fp):
    body = crockford(fp, 15)
    c = CHECK[int(''.join(format(B32.index(ch), '05b') for ch in body), 2) % 37]
    s = body + c
    return 'PNTH-' + '-'.join(s[i:i + 4] for i in range(0, 16, 4))


def b64u(b):
    import base64
    return base64.urlsafe_b64encode(b).decode('ascii').rstrip('=')


def sha(b):
    return hashlib.sha256(b).digest()


STEPS = [512, 2048, 8192, 32768, 131072, 458752]


def pad(content):
    total = 4 + len(content)
    step = next(s for s in STEPS if s >= total)
    return struct.pack('>I', len(content)) + content + b'\0' * (step - total)


ENV_ORDER = ['p', 'from', 'dev', 'cls', 'to', 'fbox', 'eph', 'ep', 'sk', 'slot', 'prev', 't', 'exp', 'z', 'iv', 'bh']
NUMERIC = {'ep', 't', 'exp'}
TEXT = {'p', 'cls', 'z'}


def field_bytes(env, k):
    v = env.get(k, b'' if k not in NUMERIC and k not in TEXT else (0 if k in NUMERIC else ''))
    if k in NUMERIC:
        return num(v)
    if k in TEXT:
        return u8(v)
    return v


def header(env):
    return b'PNV1-HDR' + b''.join(lp(field_bytes(env, k)) for k in ENV_ORDER)


def aad(env):
    return b'PNV1-AAD' + lp(env['id']) + header(env)


def env_json(env, ct, sig):
    out = {}
    for k in ['p', 'id', 'from', 'dev', 'cls', 'to', 'fbox', 'eph', 'ep', 'sk', 'slot', 'prev', 't', 'exp', 'z', 'iv', 'bh']:
        v = env.get(k, 0 if k in NUMERIC else ('' if k in TEXT else b''))
        out[k] = v if k in NUMERIC or k in TEXT else b64u(v)
    out['ct'] = b64u(ct)
    out['sig'] = b64u(sig)
    return out


def dl_bytes(dl):
    out = b'PNDL1' + lp(dl['id']) + lp(num(dl['seq'])) + lp(num(dl['made'])) + lp(num(len(dl['devs'])))
    for d in dl['devs']:
        out += lp(d['k']) + lp(u8(d['label'])) + lp(num(d['since']))
    return out


def card_bytes(card, dlb):
    return (b'PNKC1' + lp(card['id']) + lp(sha(dlb)) + lp(card['dev']) + lp(card['box']) + lp(num(card['boxSince']))
            + lp(num(card['seq'])) + lp(u8(card['name'])) + lp(u8(card['routes'])) + lp(num(card['made'])))


def main():
    selfcheck()
    hx = bytes.fromhex
    rec = hx('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60')     # RFC 8032 test 1: Kai's recovery key
    dev = hx('4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb')     # RFC 8032 test 2: Kai's device key
    boxA = hx('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a')    # RFC 7748 Alice: Kai's box key
    boxB = hx('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb')    # RFC 7748 Bob: Ana's box key
    ephk = bytes(range(1, 33))                                                     # made up: the one-time key
    sender = hx('c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7')  # RFC 8032 test 3: Kai's sender key
    recP, devP, boxAP, boxBP, ephP, senderP = ed_public(rec), ed_public(dev), x_public(boxA), x_public(boxB), x_public(ephk), ed_public(sender)
    T0 = 1766000000000
    v = {'note': 'Made by tools/make-social-vectors.py from RFC test keys and made-up bytes. Hex unless named b64u.', 'keys': {
        'rec': rec.hex(), 'recPub': recP.hex(), 'dev': dev.hex(), 'devPub': devP.hex(), 'boxA': boxA.hex(), 'boxAPub': boxAP.hex(),
        'boxB': boxB.hex(), 'boxBPub': boxBP.hex(), 'eph': ephk.hex(), 'ephPub': ephP.hex(), 'sender': sender.hex(), 'senderPub': senderP.hex()}}

    # friend codes from five fingerprints
    v['codes'] = []
    for i, pub in enumerate([recP, devP, senderP, sha(b'made-up 4'), sha(b'made-up 5')]):
        fp = sha(pub)
        v['codes'].append({'pub': pub.hex(), 'fingerprint': fp.hex(), 'code': friend_code(fp)})

    # device list and key card
    dl = {'id': recP, 'seq': 1, 'made': T0, 'devs': [{'k': devP, 'label': 'Desk', 'since': T0}]}
    dlb = dl_bytes(dl)
    dlsig = ed_sign(rec, dlb)
    card = {'id': recP, 'dev': devP, 'box': boxAP, 'boxSince': T0, 'seq': 1, 'name': 'Kai#123', 'routes': '[]', 'made': T0}
    cb = card_bytes(card, dlb)
    v['dlist1'] = {'bytes': dlb.hex(), 'sig': dlsig.hex(),
                   'json': {'p': 'PNDL1', 'id': b64u(recP), 'seq': 1, 'made': T0, 'devs': [{'k': b64u(devP), 'label': 'Desk', 'since': T0}], 'sig': b64u(dlsig)}}
    csig = ed_sign(dev, cb)
    v['card1'] = {'bytes': cb.hex(), 'sig': csig.hex(),
                  'json': {'p': 'PNKC1', 'id': b64u(recP), 'dl': v['dlist1']['json'], 'dev': b64u(devP), 'box': b64u(boxAP), 'boxSince': T0,
                           'seq': 1, 'name': 'Kai#123', 'routes': [], 'made': T0, 'sig': b64u(csig)}}
    rt = b'PNRT1' + lp(recP) + lp(num(T0))
    v['retire1'] = {'bytes': rt.hex(), 'sig': ed_sign(rec, rt).hex()}

    # seal: Kai (box A) to Ana (box B)
    for name, content in [('seal1', b'{"k":"keys.again","kv":1,"d":{}}'[:10]), ('seal2a', b'a' * 508), ('seal2b', b'b' * 509)]:
        env = {'p': 'PNV1', 'id': hx('11' * 16), 'from': recP, 'cls': 'seal', 'to': boxBP, 'fbox': boxAP, 'eph': ephP,
               't': T0 + 1000, 'iv': hx('22' * 12)}
        dh1, dh2 = x25519(ephk, boxBP), x25519(boxA, boxBP)
        key = hkdf(dh1 + dh2, env['id'], b'pantheon/v1/seal' + ephP + boxAP + boxBP, 32)
        padded = pad(content)
        ct = gcm_encrypt(key, env['iv'], padded, aad(env))
        assert gcm_decrypt(hkdf(x25519(boxB, ephP) + x25519(boxB, boxAP), env['id'], b'pantheon/v1/seal' + ephP + boxAP + boxBP, 32), env['iv'], ct, aad(env)) == padded
        v[name] = {'content': content.hex(), 'paddedLen': len(padded), 'dh1': dh1.hex(), 'dh2': dh2.hex(), 'key': key.hex(),
                   'header': header(env).hex(), 'aad': aad(env).hex(), 'env': env_json(env, ct, b'')}

    # scope: Kai's arsenal scope at epoch 3
    scope_id, scope_key = hx('33' * 16), hx('44' * 32)
    sk = sha(senderP)[:8]
    env = {'p': 'PNV1', 'id': hx('55' * 16), 'from': recP, 'cls': 'scope', 'to': scope_id, 'ep': 3, 'sk': sk, 't': T0 + 2000, 'iv': hx('66' * 12)}
    content = b'{"k":"acct.part","kv":1,"d":{"pick":"quests"}}'
    key = hkdf(scope_key, env['id'], b'pantheon/v1/scope' + scope_id + num(3) + sk, 32)
    ct = gcm_encrypt(key, env['iv'], pad(content), aad(env))
    ssg = b'PNV1-SSG' + lp(env['id']) + header(env) + lp(sha(ct))
    sig = ed_sign(sender, ssg)
    v['scope1'] = {'scopeId': scope_id.hex(), 'scopeKey': scope_key.hex(), 'epoch': 3, 'content': content.hex(), 'key': key.hex(),
                   'header': header(env).hex(), 'aad': aad(env).hex(), 'signed': ssg.hex(), 'env': env_json(env, ct, sig)}

    # open: Kai's card as an open envelope from the device
    content = json.dumps({'k': 'card', 'kv': 1, 'd': v['card1']['json']}, separators=(',', ':')).encode('utf-8')
    ct = pad(content)
    env = {'p': 'PNV1', 'from': recP, 'dev': devP, 'cls': 'open', 't': T0 + 3000, 'bh': sha(ct)}
    h = header(env)
    env['id'] = sha(b'PNV1-ID' + h)[:16]
    sig = ed_sign(dev, b'PNV1-OSG' + h)
    v['open1'] = {'content': content.hex(), 'header': h.hex(), 'id': env['id'].hex(), 'env': env_json(env, ct, sig)}

    # recovery kit
    code = hx('a5' * 20)
    salt, iv = hx('77' * 16), hx('88' * 12)
    body = json.dumps({'v': 1, 'name': 'Kai#123', 'rec': b64u(rec)}, separators=(',', ':')).encode('utf-8')
    kh = b'PNKIT1' + lp(num(T0)) + lp(recP) + lp(salt) + lp(iv)
    key = hkdf(code, salt, b'pantheon/v1/kit', 32)
    ct = gcm_encrypt(key, iv, body, kh)
    v['kit1'] = {'code': code.hex(), 'body': body.hex(), 'header': kh.hex(), 'key': key.hex(),
                 'file': {'p': 'PNKIT1', 'made': T0, 'idPub': b64u(recP), 'salt': b64u(salt), 'iv': b64u(iv), 'ct': b64u(ct)}}

    v['pad'] = {'steps': STEPS, 'len0': len(pad(b'')), 'len508': len(pad(b'x' * 508)), 'len509': len(pad(b'x' * 509))}

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    path = os.path.join(root, 'tests', 'fixtures', 'social-vectors.json')
    text = json.dumps(v, indent=1, sort_keys=True) + '\n'
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    # The engine tests read it as a script (file: pages cannot fetch): the same object as a global.
    with open(os.path.join(root, 'tests', 'js', 'social-vectors.js'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('// Made by tools/make-social-vectors.py from tests/fixtures/social-vectors.json: do not edit by hand.\n'
                "'use strict';\nwindow.PantheonSocialVectors = " + text.strip() + ';\n')
    print('self-checks passed; wrote', path)


if __name__ == '__main__':
    sys.exit(main())
