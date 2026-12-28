// Tests for the tiles page's rules (app/js/engine/tiles.js): titles and sureness, the places offered, a place's tiles
// in order, and a door as a line. Made-up tiles.
'use strict';

(function (T) {
  const P = window.PantheonTiles;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  // The shipped table's own words for rooms; a kind it doesn't know has none.
  const table = () => { const x = new XMLHttpRequest(); x.open('GET', '../../app/data/labels.json', false); x.send(); window.PantheonLabels.setTable(JSON.parse(x.responseText)); };
  table();
  const tiles = [
    { ref: 'a', tileset: 'Lua_SynthShip', places: ['Lua'], name: null, maybe: [], w: 40, h: 40, full: false },
    { ref: 'b', tileset: 'Lua_SynthShip', places: ['Lua'], name: 'SynthShip/ConCornerEll', maybe: [], w: 20, h: 20, full: true },
    { ref: 'c', tileset: '', places: [], name: null, maybe: [], w: 10, h: 10, full: false },
    { ref: 'd', tileset: 'Lua_SynthShip', places: ['Lua'], name: null, maybe: ['SynthShip/CapRoomA', 'SynthShip/CapRoomBigB', 'SynthShip/ODDCode'], w: 90, h: 40, full: false },
    { ref: 'e', tileset: 'Lua_SynthShip', places: ['Lua'], name: 'SynthShip/ConJunctionCross', maybe: [], w: 10, h: 10, full: false },
    { ref: 'f', tileset: 'KuvaFortress_Cave', places: ['Kuva Fortress', 'Lua'], name: 'KuvaFortress/ODDCode', w: 10, h: 10, full: true }
  ];

  T('Tiles: a room\'s code from the log reads as plain words, never as a code; one Pantheon has no words for counts as unnamed', () => {
    table();
    eq(['TauFornax/IntSkyPorch', 'Set/CapRoomABCWide', 'TauFornax/ObjSpyVaultNostalgia', 'TauFornax/ObjTwinsBossArena', 'TauFornax/LandmarkDocks', 'Vania/TailorshopCorridor', 'Set/InternalThing', 'Set/ODDCode', '', null].map(P.nameTitle),
      ['Room: Sky Porch', 'End room: ABC Wide', 'Spy vault: Nostalgia', 'The Twins\' arena', 'Landmark: Docks', 'Tailor shop corridor', '', '', '', '']);
    eq(P.maybeTitles(tiles[3]), ['End room: A', 'End room: Big B']);
    eq([P.placeTitle('Kuva Fortress'), P.placeTitle(''), P.placesOf({}), P.placesOf(tiles[5])], ['Kuva Fortress', 'Place not known yet', [''], ['Kuva Fortress', 'Lua']]);
    eq(tiles.map(P.sureness), ['unnamed', 'named', 'unnamed', 'maybe', 'named', 'unnamed']);
    return true;
  });

  T('Tiles: the places by name with their counts, the unknown one last, a tile seen in two counted in both; a place lists its named tiles first by title, then the biggest, numbered', () => {
    eq(P.places(tiles).map(s => [s.title, s.tiles, s.named, s.full]), [['Kuva Fortress', 1, 0, 1], ['Lua', 5, 2, 2], ['Place not known yet', 1, 0, 0]]);
    eq(P.placeTiles(tiles, 'Lua').map(t => t.ref + ':' + t.title), ['b:Corner passage: Ell', 'e:Junction: Cross', 'd:Tile 1', 'a:Tile 2', 'f:Tile 3']);
    eq([P.places(null), P.placeTiles(null, 'x')], [[], []]);
    return true;
  });

  T('Tiles: a room from the common set says who it is from, and the page counts them', () => {
    const c = (common, reviewed) => ({ ref: 'c' + common, name: null, maybe: [], places: ['Lua'], w: 9, h: 9, common, reviewed });
    eq([c(4), c(4, true), c(0, true), c(1)].map(P.commonFrom), ['from 4 players', 'from 4 players, checked by hand', 'checked by hand', 'from another player']);
    eq([P.isCommon(c(0)), P.isCommon(tiles[0]), P.isCommon(null)], [true, false, false]);
    eq(P.places([...tiles, c(4)]).map(s => s.common), [0, 1, 0]);
    return true;
  });

  T('Tiles: a door is a line through its middle along its direction; an odd one is left out', () => {
    eq(P.doorLine([50, 20, 90, 10]), { x1: 50, y1: 15, x2: 50, y2: 25 });
    eq([P.doorLine([1, 2, 3]), P.doorLine([1, 2, 'x', 4]), P.doorLine(null)], [null, null, null]);
    return true;
  });

  T('Tiles: the big view\'s edges close, lie between the cells where the values say, and hold a hole; two corners that touch are one or two by what lies between; specks go', () => {
    // A ring of strength 100 round an empty middle, 5 by 5 cells.
    const ring = Array.from({ length: 25 }, (_, i) => { const x = i % 5, y = Math.floor(i / 5); return x > 0 && x < 4 && y > 0 && y < 4 && !(x === 2 && y === 2) ? 100 : 0; });
    const all = P.rings(ring, 5, 5, 50), xs = all.map(r => r.map(p => p[0]));
    eq([all.length, all.map(r => r.length).sort((a, b) => a - b), Math.min(...xs.flat()), Math.max(...xs.flat())], [2, [4, 12], 1, 4]);
    eq(P.rings(ring, 5, 5, 25).flat().reduce((m, p) => Math.min(m, p[0]), 9), 0.75);   // (a lower level lies further out)
    eq([P.rings([100, 0, 0, 100], 2, 2, 60).length, P.rings([100, 0, 0, 100], 2, 2, 40).length], [2, 1]);
    eq([P.rings([9, 9, 9, 9], 2, 2, 5).length, P.rings([0, 0, 0, 0], 2, 2, 5).length], [1, 0]);   // (up to the drawing's rim)
    const path = P.curves(all, 3); eq([path.split('M').length - 1, path.split('Z').length - 1, P.curves(all, 5).split('M').length - 1], [2, 2, 1]);
    return !/NaN|undefined/.test(path);
  });

  T('Tiles: the big view has the ground, the sure lines and the less sure ones', () => {
    const w = 40, cells = Array.from({ length: w * w }, (_, i) => { const x = i % w, y = Math.floor(i / w); return x < 2 || y < 2 || x > 37 || y > 37 ? 0 : x >= 8 && x < 11 ? 255 : x >= 28 && x < 31 ? 90 : 26; });
    const d = P.bigDrawing(cells, w, w); eq([d.ground, d.weak, d.strong].map(p => p.split('M').length - 1), [1, 2, 1]);
    eq([P.drawnBox(cells, w, w), P.drawnBox([0, 0], 2, 1)], [{ x: -2, y: -2, w: 44, h: 44 }, { x: -4, y: -4, w: 10, h: 9 }]);
    return true;
  });

  T('Tiles: zooming keeps the point under the mouse, stays on the tile, and goes from the whole tile to a sixteenth', () => {
    const whole = { x: -10, y: -10, w: 160, h: 80 }, near = P.zoomed(whole, whole, 2, 0.25, 0.5);
    eq(near, { x: 10, y: 10, w: 80, h: 40 });   // (30, 30 is at a quarter across and half down in both)
    eq([P.zoomed(near, whole, 0.01, 0, 0), P.zoomed(near, whole, 1000, 0, 0).w, P.kept({ x: 999, y: -999, w: 80, h: 40 }, whole)], [whole, 10, { x: 70, y: -10, w: 80, h: 40 }]);
    return true;
  });
})(window.PantheonTest);
