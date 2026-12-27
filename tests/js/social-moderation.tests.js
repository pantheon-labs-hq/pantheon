// Tests for the relay owner's signature and the relay's tilesets (app/js/engine/social-moderation.js): the X-Pnth-Admin
// signature matches a fixed vector (RFC 8032's test key 3, a published test key; the relay's own tests accept the same
// header), a file that is not an Ed25519 key is refused, and the tilesets by planet. Made-up names.
'use strict';

(function (T) {
  const M = window.PantheonModeration;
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

  T('moderation: the tilesets the relay takes, with those this PC has learned; only names the relay accepts', () => {
    const l = M.tileSets([{ name: 'Orokin', open: 1, pcs: 2, bytes: 4096 }, { name: 'bad name', open: 1 }, null], [{ tileset: 'CorpusShip' }, { tileset: 'CorpusShip' }, { tileset: 'Orokin' }, { tileset: '' }, { tileset: 'no/path' }, {}]);
    const many = M.tileSetsBody(Array.from({ length: 130 }, (_, i) => 'Set' + i), true);
    return JSON.stringify(l) === JSON.stringify([{ name: 'CorpusShip', open: false, pcs: 0, bytes: 0, mine: 2 }, { name: 'Orokin', open: true, pcs: 2, bytes: 4096, mine: 1 }])
      && M.tileSets(undefined, undefined).length === 0 && many.body.open.length === 100 && JSON.stringify(M.tileSetsBody(['A', 'A', 'x y'], false).body) === '{"close":["A"]}' && !M.tileSetsBody(['x y'], true).ok;
  });
  T('moderation: tilesets under their planets, one without a planet last', () => {
    window.PantheonLabels.setTable({ tilesets: { TauFornax: { name: 'Fornax' } } });
    if (M.tileSetPlaces([{ name: 'Fornax_TauFornax' }, { name: 'Hollvania_MadeUpSet' }]).map(x => x.place + ':' + x.sets[0].kind).join('|') !== 'Fornax:Fornax|H\u00f6llvania:Made Up Set') return false;
    const p = M.tileSetPlaces(M.tileSets([{ name: 'Orokin', open: 0 }, { name: 'Void_Orokin', open: 1 }], [{ tileset: 'KuvaFortress_Grineer' }, { tileset: 'Lua_Orokin' }, { tileset: 'Lua_Grineer_Two' }]));
    return p.map(x => x.place + ':' + x.sets.map(s => s.kind + '=' + s.name).join(',')).join('|')
      === 'Kuva Fortress:Grineer=KuvaFortress_Grineer|Lua:Grineer Two=Lua_Grineer_Two,Orokin=Lua_Orokin|Void:Orokin=Void_Orokin|:Orokin=Orokin' && M.tileSetPlaces(undefined).length === 0;
  });
})(window.PantheonTest);
