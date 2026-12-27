// Tests for players' profile pictures (app/js/engine/social-profile.js, faces.js): which ids count, and what a friend's
// Pantheon draws for one. Made-up ids. The flow between made-up players is in feed-flow.node.js.
'use strict';

(function (T) {
  const P = window.PantheonProfile, E = window.PantheonEnvelope, G = '/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph';

  T('profile picture: only a glyph\'s game id counts, and only when this PC\'s game data lists it as a cosmetic', () => {
    const bad = ['', null, 5, {}, 'https://example.com/x.png', '/Lotus/Powersuits/Excalibur/Excalibur', G + '/../../x', G + '?x', 'x' + G, G + ' ', G + 'x'.repeat(200)];
    return P.idOf(G) === G && bad.every(b => P.idOf(b) === '') && P.known(G, { category: 'Cosmetic' }) === G && P.known(G, null) === '' && P.known(G, { category: 'Mod' }) === '';
  });
  T('profile picture: the part holds the id only; none chosen still makes a part; a friend\'s part is checked again', () => {
    const p = P.part(G, 5), k = E.readContent(E.contentBytes('profile', Object.assign({ url: 'x' }, p)));
    return JSON.stringify(p) === JSON.stringify({ glyph: G, updated: 5 }) && P.part('', 5).glyph === '' && k.ok && k.known && !('url' in k.data)
      && P.clean({ glyph: 'javascript:1' }).glyph === '' && P.clean(null) === null && !E.readContent(E.contentBytes('profile', { glyph: 'x'.repeat(300), updated: 5 })).ok;
  });
  T('profile picture: without one, the first letter (whole, also outside the basic letters) on a colour kept by key', () =>
    P.letter(' ana') === 'A' && P.letter('') === '?' && P.letter('\ud83d\ude00x') === '\ud83d\ude00' && P.hue('abc') === P.hue('abc') && P.hue('abc') !== P.hue('abd') && P.hue('x'.repeat(50)) < 360);
})(window.PantheonTest);
