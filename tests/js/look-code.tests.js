// Tests for look codes (app/js/engine/look-code.js, Looks step 3), over made-up configs and ids only: a look goes out as
// game paths and colours, never an ItemId or the config's name; a damaged, cut-short, oversize or odd code is refused;
// what decode gives back is only the shape it knows, within its caps.
'use strict';

(function (T) {
  const C = window.PantheonLookCode, L = window.PantheonLooks;
  const ITEM = '/Lotus/MadeUp/Frame';
  const skins = new Map([['aaaaaaaaaaaaaaaaaaaaaaaa', '/Lotus/Upgrades/Skins/MadeUp/OwnedHelmet']]);
  const config = () => ({
    Name: 'My secret look name', Upgrades: ['bbbbbbbbbbbbbbbbbbbbbbbb'],
    Skins: ['AAAAAAAAAAAAAAAAAAAAAAAA', '', '/Lotus/Upgrades/Skins/MadeUp/Syandana', 'cccccccccccccccccccccccc'],
    pricol: { t0: L.toSigned('#112233'), t1: 0x40445566, en: -1 }, attcol: [], sigcol: { t0: 'bad' }
  });
  const body = code => JSON.parse(decodeURIComponent(escape(atob(code.split('.')[2].replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((code.split('.')[2].length + 3) % 4)))));
  const make = obj => { const b = btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); return ['PANL1', 'F', b, C.sum('F' + b)].join('.'); };

  T('look code: parts go out as game paths (a skin copy through the kept link), colours as hex; no ItemId and no config name, and it reads back the same', () => {
    const e = C.encode('F', ITEM, config(), { skins });
    const b = body(e.code), d = C.decode('  ' + e.code.slice(0, 20) + '\n' + e.code.slice(20) + ' ');
    return e.ok && e.unshared === 1 && /^PANL1\.F\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/.test(e.code) &&
      !/[0-9a-f]{24}/i.test(JSON.stringify(b)) && !/secret/.test(JSON.stringify(b)) && Object.keys(b).join() === 'v,item,parts,colours,u' &&
      JSON.stringify(b.parts) === '[[0,"/Lotus/Upgrades/Skins/MadeUp/OwnedHelmet"],[2,"/Lotus/Upgrades/Skins/MadeUp/Syandana"]]' &&
      JSON.stringify(b.colours) === '{"pricol":{"t0":"112233","t1":"40445566","en":"FFFFFF"}}' && b.u === 1 &&
      d.ok && d.kind === 'F' && d.item === ITEM && d.parts.length === 2 && d.parts[1].place === 2 && d.colours.pricol.t1 === '40445566' && d.unshared === 1;
  });

  T('look code: the decoded look as a config reads back to the same parts and colours', () => {
    const d = C.decode(C.encode('W', ITEM, config(), { skins }).code), cfg = C.toConfig(d);
    const r = L.readConfig(cfg, 0, { nameOf: id => ({ name: id.split('/').pop() }) });
    return cfg.Skins.length === 3 && cfg.Skins[1] === '' && cfg.pricol.t0 === L.toSigned('#112233') && cfg.pricol.t1 === 0x40445566 &&
      r.parts.map(p => p.name).join(',') === 'OwnedHelmet,Syandana' && r.colours[0].slots.length === 3;
  });

  T('look code: refuses nothing to share, an unknown item or kind, and gives no code for an all-default config', () => {
    return !C.encode('F', ITEM, {}).ok && !C.encode('X', ITEM, config()).ok && !C.encode('F', 'not a path', config()).ok && !C.encode('F', ITEM, null).ok &&
      !C.encode('F', ITEM, { Skins: ['dddddddddddddddddddddddd'] }).ok && C.encode('F', ITEM, { Skins: ['/Lotus/MadeUp/Part'] }).ok;
  });

  T('look code: a changed, cut-short, oversize, foreign or newer code is refused before it is read', () => {
    const code = C.encode('F', ITEM, config(), { skins }).code, bits = code.split('.');
    const changed = [bits[0], bits[1], bits[2].slice(0, -2) + (bits[2].slice(-2) === 'AA' ? 'BB' : 'AA'), bits[3]].join('.');
    const big = 'PANL1.F.' + 'A'.repeat(C.MAX_CODE) + '.00000000';
    return !C.decode('').ok && !C.decode(null).ok && !C.decode(changed).ok && !C.decode(bits.slice(0, 3).join('.')).ok && /incomplete/.test(C.decode('PANL1.F').error) &&
      /too long/.test(C.decode(big).error) && /too long/.test(C.decode(' '.repeat(C.MAX_CODE * 3)).error) && !C.decode('PAN1.W.abc.12345678').ok &&
      !C.decode(make({ v: 2, item: ITEM, parts: [[0, '/Lotus/X']] })).ok && !C.decode(make({ v: 1, item: 'nope', parts: [[0, '/Lotus/X']] })).ok &&
      !C.decode(make({ v: 1, item: ITEM, parts: [], colours: {} })).ok && !C.decode(make([1, 2])).ok;
  });

  T('look code: decode keeps only the known shape: at most 64 parts, places 0-63 once each, game paths only, the 5 colour blocks and their slots', () => {
    const many = Array.from({ length: 80 }, (_, i) => [i, '/Lotus/MadeUp/P' + i]);
    const d = C.decode(make({ v: 1, item: ITEM, u: 9999, extra: '<script>', parts: [[0, 'javascript:x'], [1, '/Lotus/A'], [1, '/Lotus/B'], [-1, '/Lotus/C'], [2.5, '/Lotus/D'], 'x', [3, '/Lotus/E', 1]].concat(many.slice(10)),
      colours: { pricol: { t0: '123456', zz: '654321', t1: 'GGGGGG', t2: 5 }, eyecol: { e1: 'aabbccdd' }, __proto__: { t0: '000000' }, ugly: { t0: '111111' } } }));
    const capped = C.decode(make({ v: 1, item: ITEM, parts: many }));
    return d.ok && d.parts.map(p => p.place).slice(0, 2).join() === '1,10' && d.parts[0].id === '/Lotus/A' && d.unshared === 0 && !('extra' in d) &&
      JSON.stringify(d.colours) === '{"pricol":{"t0":"123456"},"eyecol":{"e1":"AABBCCDD"}}' &&
      capped.parts.length === 64 && capped.parts.every(p => p.place < 64);
  });

  T('look code: the skins an account holds, from the raw list, the kept counts and the kept links; the kind for an arsenal group', () => {
    const s = C.ownedSkins({ WeaponSkins: [{ ItemType: '/Lotus/A' }, null], OtherHeld: { WeaponSkins: { '/Lotus/B': 2 } }, WeaponSkinIds: { aaaaaaaaaaaaaaaaaaaaaaaa: '/Lotus/C' } });
    return s.has('/Lotus/A') && s.has('/Lotus/B') && s.has('/Lotus/C') && s.size === 3 && C.ownedSkins(null).size === 0 &&
      C.kindOf('Warframes') === 'F' && C.kindOf('Primary') === 'W' && C.kindOf('Companion') === 'C' && C.kindOf('Archwing') === 'O';
  });
})(window.PantheonTest);
