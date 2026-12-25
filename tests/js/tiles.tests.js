// Tests for the tile atlas's page rules (app/js/engine/tiles.js, plan 56b): titles, roles and sureness, outlines fitted
// to a box, a tileset's tiles in order, neighbours, and the room under a point for the names on hover. Made-up tiles.
'use strict';

(function (T) {
  const P = window.PantheonTiles;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const tiles = [
    { id: 0, tileset: 'Synth', name: null, label: 'Room 1', role: '', maybe: [], seen: 2, links: [{ id: 2, times: 1 }] },
    { id: 1, tileset: 'Synth', name: 'Synth/ConJunctionCross', label: 'Room 2', role: 'junction', maybe: [], seen: 5, links: [{ id: 2, times: 4 }, { id: 0, times: 1 }, { id: 9, times: 3 }] },
    { id: 2, tileset: 'Synth', name: null, label: 'Room 3', role: '', maybe: ['Synth/HallEll', 'Synth/HallSquare'], seen: 3, links: [] },
    { id: 3, tileset: 'Synth', name: 'Synth/CapRoomWide', label: 'Room 4', role: 'cap', maybe: [], seen: 7, links: [] },
    { id: 4, tileset: 'Synth', name: null, label: 'Room 5', role: '', maybe: [], seen: 9, links: [] }
  ];

  T('Tiles (plan 56b): a tile\'s title drops its tileset and spaces its words; an unnamed tile keeps its label; roles and sureness read plainly', () => {
    eq(P.tileTitle(tiles[1]), 'Con Junction Cross');
    eq(P.tileTitle({ name: 'TauFornax/IntSkyPorch' }), 'Int Sky Porch');
    eq(P.tileTitle({ name: 'Set/CapRoomABCWide' }), 'Cap Room ABC Wide');
    eq(P.tileTitle(tiles[0]), 'Room 1');
    eq([P.roleLabel('cap'), P.roleLabel('straight'), P.roleLabel('junction'), P.roleLabel(''), P.roleLabel('odd')], ['Cap room', 'Connector', 'Junction', 'Room', 'Room']);
    eq(tiles.map(P.sureness), ['unnamed', 'named', 'maybe', 'named', 'unnamed']);
    eq([P.tilesetTitle('Synth'), P.tilesetTitle(''), P.tilesetTitle(null)], ['Synth', 'Tileset not known yet', 'Tileset not known yet']);
    return true;
  });

  T('Tiles (plan 56b): an outline is fitted inside its box with its shape kept and centred; too few points give nothing', () => {
    eq(P.outlinePath(square, 100, 0), 'M0 0 L100 0 L100 100 L0 100 Z');
    eq(P.outlinePath([[0, 0], [20, 0], [20, 10], [0, 10]], 100, 10), 'M10 30 L90 30 L90 70 L10 70 Z');
    eq(P.outlinePath([[5, 5], [6, 6]], 100, 0), '');
    eq(P.outlinePath(null, 100, 0), '');
    return true;
  });

  T('Tiles (plan 56b): a tileset lists named tiles first by title, then the maybes, then the unnamed by how often seen; tilesets with tiles, most levels first', () => {
    eq(P.tilesetTiles(tiles).map(t => t.id), [3, 1, 2, 4, 0]);
    eq(P.tilesetTiles(tiles)[0].roleText, 'Cap room');
    const sum = { tilesets: [{ tileset: 'B', levels: 3, tiles: [tiles[0]] }, { tileset: 'A', levels: 3, tiles: tiles }, { tileset: 'C', levels: 9, tiles: [] }] };
    eq(P.tilesets(sum), [{ tileset: 'A', levels: 3, tiles: 5, named: 2 }, { tileset: 'B', levels: 3, tiles: 1, named: 0 }]);
    eq(P.tilesets(null), []);
    return true;
  });

  T('Tiles (plan 56b): a tile\'s neighbours, most often first, unknown ids left out', () => {
    eq(P.neighbours(tiles[1], tiles), [{ id: 2, title: 'Room 3', times: 4 }, { id: 0, title: 'Room 1', times: 1 }]);
    eq(P.neighbours(tiles[2], tiles), []);
    return true;
  });

  T('Tiles (plan 56b): on a level\'s map, the room under the pointer (the smallest holding it), and its words on hover', () => {
    const level = { rooms: [
      { tile: 1, label: 'Room 2', name: 'Synth/ConJunctionCross', outline: [[0, 0], [100, 0], [100, 100], [0, 100]] },
      { tile: 2, label: 'Room 3', name: null, outline: [[40, 40], [60, 40], [60, 60], [40, 60]] },
      { tile: 3, label: 'Room 4', name: 'Synth/CapRoomWide', outline: [[200, 0], [260, 30], [200, 60]] }] };
    eq(P.roomAt(level, 10, 10).tile, 1);
    eq(P.roomAt(level, 50, 50).tile, 2);
    eq(P.roomAt(level, 210, 30).tile, 3);
    eq(P.roomAt(level, 255, 5), null);
    eq(P.roomAt(level, 150, 50), null);
    eq(P.hoverText(P.roomAt(level, 10, 10)), 'Con Junction Cross');
    eq(P.hoverText(P.roomAt(level, 50, 50)), 'Room 3 (not named yet)');
    eq(P.hoverText(null), '');
    return true;
  });
})(window.PantheonTest);
