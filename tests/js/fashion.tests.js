// Tests for fashion cards (app/js/engine/fashion.js) and the card on a post (engine/social-cards.js). Made-up names; the
// folders in the paths are shaped like the game's, because a part's place is told from them.
'use strict';

(function (T) {
  const F = window.PantheonFashion, L = window.PantheonLooks, K = window.PantheonLookCode, C = window.PantheonCards, S = '/Lotus/Upgrades/Skins/';
  const NAMES = { [S + 'MadeUp/AHelmet']: 'Madeup Helmet', [S + 'MadeUp/ASkin']: 'Madeup Skin', [S + 'MadeUp/AAgileAnims']: 'Madeup Agile Animation Set', [S + 'Armor/MadeUp/XArmorC']: 'Madeup Chest Plate',
    [S + 'Armor/MadeUp/XArmorA']: 'Madeup Shoulder Plates', [S + 'Armor/MadeUp/XArmorL']: 'Madeup Leg Plates', [S + 'Crowns/MadeUpCrown']: 'Madeup Signa', [S + 'Effects/MadeUpFx']: 'Madeup Ephemera',
    [S + 'Scarves/MadeUpScarf']: 'Madeup Syandana', [S + 'Sigils/MadeUpSigil']: 'Madeup Sigil', [S + 'Holiday/MadeUpBadge']: 'Madeup Emblem' };
  const nameOf = p => (NAMES[p] ? { name: NAMES[p], kind: 'Customs' } : null), at = n => Object.keys(NAMES).find(k => NAMES[k] === 'Madeup ' + n);
  const config = { Skins: [at('Helmet'), at('Shoulder Plates'), at('Leg Plates'), at('Skin'), at('Syandana'), at('Sigil'), at('Agile Animation Set'), at('Chest Plate'), at('Ephemera'), at('Shoulder Plates'), at('Leg Plates'), at('Signa'), at('Emblem'), S + 'MadeUp/Nameless'],
    pricol: { t0: L.toSigned('#112233'), t3: L.toSigned('#445566'), m0: L.toSigned('#123456'), en: L.toSigned('#00C8FF') }, attcol: { en: L.toSigned('#FF0000') } };
  const row = i => ({ value: '0x00' + (i === 47 ? '112233' : (0x300000 + i).toString(16)) }), index = L.palettes([{ id: '/Lotus/P', name: 'Madeup Color Palette', entry: { hexColours: Array.from({ length: 90 }, (_, i) => row(i)) } }]);
  const sheet = () => F.sheet(L.readConfig(config, 0, { nameOf }), { title: 'Madeup Frame', item: '/Lotus/Powersuits/MadeUp', kind: 'F', nameColour: h => L.nameColour(index, h, new Set(), 1) });

  T('fashion: every part stands under the colors it takes: armor, signa and ephemera under the attachments; both sides of an armor are one line; no animation sets', () => {
    const g = sheet().groups, say = g.map(x => x.label + ': ' + x.rows.map(r => r.slot + '=' + r.name.replace('Madeup ', '')).join(', ')).join(' | ');
    return say === 'Warframe: Skin=Skin, Helmet=Helmet | Attachments: Chest=Chest Plate, Shoulders=Shoulder Plates, Knees=Leg Plates, Signa=Signa, Ephemera=Ephemera | Syandana: Syandana=Syandana | Sigil: Sigil=Sigil, Emblem=Emblem' && sheet().left === 1;
  });
  T('fashion: different armor on the left and right shoulder and knee is listed side by side, each with its side; a side left bare isn\'t listed', () => {
    const look = skins => F.sheet(L.readConfig({ Skins: skins }, 0, { nameOf: p => ({ name: p.split('/').pop().replace(/_/g, ' ') }) }), { title: 'x', kind: 'F' }).groups[0].rows.map(r => r.slot + '=' + r.name).join(), A = S + 'Armor/MadeUp/';
    const mixed = ['', A + 'One_Shoulder_Plates', A + 'One_Knee_Plates', '', '', '', '', '', '', A + 'Two_Shoulder_Plates', A + 'Two_Knee_Plates'], half = ['', '', A + 'One_Knee_Plates', '', '', '', '', '', '', A + 'Two_Shoulder_Plates'];
    const named = ['', A + 'Left_Three_Shoulder_Guard', '', '', '', '', '', '', '', A + 'Right_Three_Shoulder_Guard'];
    return look(mixed) === 'Left shoulder=One Shoulder Plates,Right shoulder=Two Shoulder Plates,Left knee=One Knee Plates,Right knee=Two Knee Plates' && look(half) === 'Right shoulder=Two Shoulder Plates,Left knee=One Knee Plates' && look(named) === 'Shoulders=Three Shoulder Guard';
  });
  T('fashion: a front and a back sigil are two lines, each with its side; the same one on both is one line; they share the sigil colors', () => {
    const wear = (front, back) => { const skins = Array(14).fill(''); skins[12] = front; skins[13] = back; return F.sheet(L.readConfig({ Skins: skins, sigcol: { t0: -1 } }, 0, { nameOf: p => ({ name: p.split('/').pop().replace(/_/g, ' ') }) }), { title: 'x', kind: 'F' }).groups; };
    const A = S + 'Sigils/One_Sigil', B = S + 'Sigils/Two_Sigil', say = g => g[0].rows.map(r => r.slot + '=' + r.name).join();
    return say(wear(A, B)) === 'Front sigil=One Sigil,Back sigil=Two Sigil' && say(wear('', B)) === 'Back sigil=Two Sigil' && say(wear(A, A)) === 'Sigil, front and back=One Sigil' && wear(A, B).length === 1 && wear(A, B)[0].colours[0].hex === '#FFFFFF';
  });
  T('fashion: a color is named by palette, column letter and row; one in no palette by its hex value; unset ones are the defaults', () => {
    const g = sheet().groups, c = g[0].colours;
    return c.length === 8 && c[0].palette === 'Madeup' && c[0].code === 'C10' && c[1] === null && c[3].label === 'Accents' && c[3].code === '#445566' && c[4].label === 'Emissive' && c[6].label === 'Energy' && g[2].colours === null;
  });
  T('fashion: the light behind the figure is the look\'s own energy color; gold when it has no strong color', () => {
    const gray = F.tone({ groups: [{ key: 'pricol', colours: [{ hex: '#808080' }] }] });
    return F.tone(sheet()).glow.join() === '0,200,255' && gray.glow.join() === '201,162,74' && F.tone(sheet()).night.every(v => v < 40);
  });
  T('fashion: the caption lists every part and color, and leaves the look code out when Instagram would refuse the length', () => {
    const t = F.caption(sheet(), 'PANL1.x'), long = F.caption(sheet(), 'P'.repeat(3000));
    return t.includes('Ephemera: Madeup Ephemera') && t.includes('Warframe: Madeup C10, default') && t.includes('Syandana: default') && t.includes('PANL1.x') && t.includes('#fashionframe') && long.length < 2200 && !long.includes('PPP');
  });
  T('fashion: a look goes on a post as its code and names, opens as the same look, and nothing else comes through', () => {
    const code = K.encode('F', '/Lotus/Powersuits/MadeUp', config).code, card = C.ofLook(code, sheet()), got = C.clean(Object.assign(JSON.parse(JSON.stringify(card)), { url: 'https://example.com/x.png', name: 'n\u202e'.repeat(90) })), open = C.look(card);
    return card.k === 'fashion' && Object.keys(got).join() === 'k,code,name,parts' && got.name.length <= 60 && !got.name.includes('\u202e') && open.names.get(at('Signa')) === 'Madeup Signa'
      && open.look.pricol.t0 === config.pricol.t0 && open.item === '/Lotus/Powersuits/MadeUp' && C.words(card).startsWith('Fashion: Madeup Frame, ') && C.size(card) < 2500
      && [null, 'x', code + 'x', 'PANL1.F.x.y'].every(x => C.clean({ k: 'fashion', code: x, name: 'x' }) === null) && C.clean({ k: 'fashion', code, name: 'x', parts: 5 }).parts.length === 0;
  });
  T('fashion: a weapon with no parts and a look with nothing in it make a sheet without failing', () => {
    const w = F.sheet(L.readConfig({ pricol: { t0: -1 } }, 0, { nameOf }), { title: 'Madeup Rifle', kind: 'W' }), none = F.sheet(L.readConfig(null, 0, {}), null);
    return w.groups.length === 1 && w.groups[0].label === 'Weapon' && !w.groups[0].rows.length && none.groups.length === 0 && none.title === 'A look' && F.tone(none).glow.length === 3;
  });
  // The drawing (app/js/fashion-draw.js): every arrangement, style and shape, with a cut-out, a whole picture and none.
  // A canvas that notes each text's corners as they land on the card, turned text too, tells what would run off it.
  const draw = o => {
    const c = document.createElement('canvas'), x = c.getContext('2d'), off = [], own = x.fillText;
    x.fillText = (text, tx, ty) => {
      const m = x.measureText(text), t = x.getTransform();
      for (const [px, py] of [[tx - m.actualBoundingBoxLeft, ty - m.actualBoundingBoxAscent], [tx + m.actualBoundingBoxRight, ty + m.actualBoundingBoxDescent]]) {
        const at = t.transformPoint(new DOMPoint(px, py));
        if (at.x < 0 || at.y < 0 || at.x > c.width || at.y > c.height) { off.push(text); break; }
      }
      own.call(x, text, tx, ty);
    };
    fashionDraw(c, Object.assign({ icons: new Map(), name: 'Madeup Tenno', scale: 0.25 }, o));
    return off;
  };
  const picture = whole => { const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 60; c.height = 120; x.fillStyle = '#888'; x.fillRect(whole ? 0 : 20, whole ? 0 : 10, whole ? 60 : 20, whole ? 120 : 100); return fashionReady(c); };
  T('fashion: every layout, arrangement, style and shape draws, with a cut-out, a whole picture or none, and no words run off the card', () => {
    const cut = picture(false), full = picture(true), s = sheet(), looks = [{ sheet: s, picture: cut }, { sheet: s, picture: full }, { sheet: s }, { sheet: s }], bad = []; let drawn = 0;
    for (const layout in FASHION_LAYOUTS) for (const kind in FASHION_LAYOUTS[layout].kinds) for (const style in FASHION_STYLES) for (const size in FASHION_SIZES) {
      fashionPages({ sheet: s, layout, kind }).forEach((p, page) => {
        const picks = [{ picture: cut, second: cut }, { picture: full }, {}][drawn % 3], off = draw(Object.assign({ sheet: s, layout, kind, style, size, page, looks: looks.slice(0, 1 + drawn % 4) }, picks));
        drawn++; if (off.length) bad.push([layout, kind, style, size, page, off[0]].join(' '));
      });
    }
    return drawn === 8 * (18 - 3 + 4 + 3 + 1 + s.groups.length) && !bad.length ? true : drawn + ' drawn; ' + bad.slice(0, 5).join(' | ');
  });
  T('fashion: a very long name, many parts, a weapon and an empty look draw too', () => {
    const long = Object.assign({}, sheet(), { title: 'Madeup Frame With A Very Long Name Prime' }), g = long.groups[1], many = Object.assign({}, long, { groups: [long.groups[0], Object.assign({}, g, { rows: Array.from({ length: 14 }, (_, i) => ({ slot: 'Right shoulder', name: 'Madeup Extraordinarily Long Plates ' + i, id: 'x' + i })) })] });
    const weapon = F.sheet(L.readConfig({ pricol: { t0: -1 } }, 0, { nameOf }), { title: 'Madeup Rifle', kind: 'W' }), none = F.sheet(L.readConfig(null, 0, {}), null), bad = [];
    for (const s of [long, many, weapon, none]) for (const layout in FASHION_LAYOUTS) for (const kind in FASHION_LAYOUTS[layout].kinds) for (const size of ['post', 'square', 'wide']) fashionPages({ sheet: s, layout, kind }).forEach((p, page) => { const off = draw({ sheet: s, layout, kind, style: 'ornate', size, page }); if (off.length) bad.push([s.title, layout, kind, size, off[0]].join(' ')); });
    return bad.length ? bad.length + ': ' + bad.slice(0, 5).join(' | ') : true;
  });
  T('fashion: a picture\'s see-through edge is left out, and its middle follows the figure', () => {
    const c = picture(false), w = picture(true);
    return c.cut && !w.cut && Math.abs(c.box.x - 20) < 2 && Math.abs(c.box.h - 100) < 3 && Math.abs(c.at(0.5) - 0.5) < 0.1 && w.box.w === 60;
  });
})(window.PantheonTest);
