// The Portau table drawn by Pantheon (2026-12-25, the owner: "its own virtual copy of the table that can show each turn
// that was played, including shuffling cards or turning in a hand", and "indicators on the cards in your hand if they're
// being called to be played or shuffled", with "icons for each type of play"). Three things:
//   portauTable(view)     the table itself: both hands, the 13 slots, the marks on the cards
//   portauLiveTable(pg)   the same table for the game going on, on Heimdall
//   portauGamesOpen()     the games kept, set out again move by move, with the figures of each
// The working-out is app/js/engine/portau-replay.js; this file only draws it. It asks the helper once, when the games are
// opened (/api/account/portau-games), and runs nothing while they are closed. A card not read is drawn as "?", one in
// doubt with a dashed edge and a "?", and neither ever carries a mark.
'use strict';

// The icons, as corners on a 24 by 24 square, filled by the even-odd rule: straight lines only, so that the page and the
// overlay over the game (Pantheon.Overlay.psm1) can draw the very same shapes.
const PORTAU_ICONS = {
  offensive: 'M12 1L15 5L15 14L19 14L19 17L13.5 17L13.5 23L10.5 23L10.5 17L5 17L5 14L9 14L9 5Z',                                 // a sword
  defensive: 'M12 2L21 5L21 12L18.5 17L12 22L5.5 17L3 12L3 5Z',                                                                  // a shield
  blocking: 'M8 2L16 2L22 8L22 16L16 22L8 22L2 16L2 8ZM5.5 10L5.5 14L18.5 14L18.5 10Z',                                          // a stop sign
  setup: 'M2 22L2 16L8.5 16L8.5 11L15 11L15 6L22 6L22 22Z',                                                                      // steps going up
  play: 'M12 2L21 12L15.5 12L15.5 22L8.5 22L8.5 12L3 12Z',                                                                       // up, onto the table
  trade: 'M2 5L15 5L15 1.5L22 6.5L15 11.5L15 8L2 8ZM22 16L9 16L9 12.5L2 17.5L9 22.5L9 19L22 19Z',                                // out and in
  turnin: 'M9 2L15 2L15 9L20 9L12 17L4 9L9 9ZM2 19L22 19L22 22L2 22Z'                                                            // the hand laid down
};
const PORTAU_TYPES = {
  offensive: ['Offensive', 'takes points now'],
  defensive: ['Defensive', 'passes up points to keep your opponent from a bigger play'],
  blocking: ['Blocking', 'takes a slot your opponent could score on'],
  setup: ['Setup', 'gets a bigger play ready for later']
};

function portauSvg(cls, box, paths, more) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', box); svg.setAttribute('class', cls); svg.setAttribute('aria-hidden', 'true');
  for (const k in more || {}) svg.setAttribute(k, more[k]);
  for (const [name, d] of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); if (name) p.setAttribute('class', name); svg.append(p); }
  return svg;
}
const portauIcon = name => portauSvg('pt-icon pt-icon-' + name, '0 0 24 24', [['', PORTAU_ICONS[name]]], { 'fill-rule': 'evenodd' });

// A slot, in the manner of the game's own (drawn here, not taken from it): a tall four-pointed star with a steel edge and
// two outlines inside each other. Its light is wide faint strokes under the edge: they stand still and need no filter.
// gives: what a card scores there (engine/portau-replay.js worth), null where a card lies.
const PORTAU_STAR = 'M50 4Q62 72 96 100Q62 128 50 196Q38 128 4 100Q38 72 50 4Z', PORTAU_STAR_IN = 'M50 26Q59 78 84 100Q59 122 50 174Q41 122 16 100Q41 78 50 26Z', PORTAU_STAR_MID = 'M50 44Q56 84 75 100Q56 116 50 156Q44 116 25 100Q44 84 50 44Z';
function portauStar(gives) {
  const lit = gives === 7 || gives === 4;
  return portauSvg('pt-star', '0 0 100 200', [...(lit ? [['pt-halo-3', PORTAU_STAR], ['pt-halo-2', PORTAU_STAR], ['pt-halo-1', PORTAU_STAR]] : []), ['pt-star-edge', PORTAU_STAR], ['pt-star-line', PORTAU_STAR_IN], ['pt-star-line', PORTAU_STAR_MID],
    ...(gives === 7 ? [['pt-spark', 'M24 40l3 7l-3 7l-3 -7ZM77 28l3 8l-3 8l-3 -8ZM68 58l2 5l-2 5l-2 -5ZM33 14l2 5l-2 5l-2 -5Z']] : [])]);
}
// The four suits' signs, drawn here after the game's (each on a 100 by 100 square, even-odd): red moon and star, blue
// clover and leaf. The log's card ids give a suit's number (0 to 3): PORTAU_SUIT_OF, matched on 21 cards seen put down in
// real games on 2026-12-25. A card whose suit isn't known has no sign and plain dark letters.
const PORTAU_SUITS = {
  moon: 'M20 5C62 -4 86 22 86 50C86 78 62 104 20 95C44 88 56 70 56 50C56 30 44 12 20 5Z',
  star: 'M50 0L56.1 35.2L74 26L64.8 43.9L100 50L64.8 56.1L74 74L56.1 64.8L50 100L43.9 64.8L26 74L35.2 56.1L0 50L35.2 43.9L26 26L43.9 35.2Z',
  clover: 'M9 50A41 41 0 1 1 91 50A41 41 0 1 1 9 50ZM43 17Q50 13 57 17Q59 41 83 43Q87 50 83 57Q59 59 57 83Q50 87 43 83Q41 59 17 57Q13 50 17 43Q41 41 43 17ZM22 9Q50 -9 78 9ZM22 91Q50 109 78 91ZM9 22Q-9 50 9 78ZM91 22Q109 50 91 78Z',
  leaf: 'M50 0Q55 8 56 15Q64 12 75 3Q72 14 69 23Q80 21 92 15Q86 30 78 39Q90 40 100 37Q88 48 74 56Q64 60 54 58L52 97L48 97L46 58Q36 60 26 56Q12 48 0 37Q10 40 22 39Q14 30 8 15Q20 21 31 23Q28 14 25 3Q36 12 44 15Q45 8 50 0Z'
};
const PORTAU_SUIT_OF = ['moon', 'leaf', 'star', 'clover'];
const portauSuit = c => PORTAU_SUITS[c.suit] ? c.suit : PORTAU_SUIT_OF[c.suit] || null;

// The figures of J, Q, K and the Joker: Pantheon's own, half a figure each, drawn again upside down as on any playing
// card. [class, path] on the card's 100 by 140.
const PORTAU_FIGURES = {
  J: [['pf-dark', 'M36 40Q32 14 50 12Q68 14 64 40L60 44H40Z'], ['pf-pale', 'M45 36H55V50L50 56L45 50Z'], ['pf-pale', 'M41 25Q40 38 50 44Q60 38 59 25Z'], ['pf-dark', 'M14 74Q14 54 34 48L46 47L56 70Z'], ['pf-pale', 'M20 73Q20 60 30 56L38 60L34 72Z'],
    ['pf-gold', 'M42 47L50 58L58 47L90 42Q93 48 88 53L66 58L54 70L32 72Z'], ['pf-gold', 'M37 23H63V29H37ZM41 26A9 9 0 1 0 59 26A9 9 0 1 0 41 26Z'], ['pf-pale', 'M45.5 26A4.5 4.5 0 1 0 54.5 26A4.5 4.5 0 1 0 45.5 26Z'], ['pf-line', 'M45 36H48M52 36H55M48 40H52M58 53L88 46M50 58L42 71M24 71Q25 63 31 60M22 56Q30 58 36 52']],
  Q: [['pf-dark', 'M34 62Q30 20 50 18Q70 20 67 60L58 54H42Z'], ['pf-pale', 'M45 38H55V50H45Z'], ['pf-pale', 'M41 26Q40 40 50 46Q60 40 59 26Q50 20 41 26Z'], ['pf-dark', 'M22 74L36 56L64 56L78 67Z'], ['pf-gold', 'M33 50Q50 58 67 50Q68 72 50 72Q32 72 33 50Z'], ['pf-pale', 'M40 51Q50 56 60 51Q59 61 50 61Q41 61 40 51Z'],
    ['pf-gold', 'M40 26Q38 8 52 3L58 3Q46 10 48 22ZM52 24Q50 10 64 3L70 3Q58 12 60 26Z'], ['pf-gold', 'M82 30H85.5V68H82ZM75 16A8.75 8.75 0 1 0 92.5 16A8.75 8.75 0 1 0 75 16ZM79 16A4.75 4.75 0 1 1 88.5 16A4.75 4.75 0 1 1 79 16ZM79 25H88.5L85.5 31H82Z'], ['pf-pale', 'M66 60L80 52Q88 48 88 54Q86 60 80 60L70 68Z'],
    ['pf-line', 'M44 34H48M52 34H56M48 41H52M35 58L41 58M37 65L43 62M43 71L46 62M65 58L59 58M63 65L57 62M57 71L54 62M50 61V72M38 30Q36 44 38 52M63 30Q65 44 63 52']],
  K: [['pf-pale', 'M45 36H55V50H45Z'], ['pf-dark', 'M38 26Q36 10 50 9Q64 10 62 26Z'], ['pf-pale', 'M40 24Q39 38 50 45Q61 38 60 24Q50 19 40 24Z'], ['pf-dark', 'M24 50L44 46L86 60L82 68L18 74Z'], ['pf-gold', 'M24 50L44 46L88 59L86 63L43 50L27 54Z'], ['pf-pale', 'M18 54L26 54L25 73L16 74Z'], ['pf-gold', 'M14 50L24 43L29 48L27 57L15 58Z'],
    ['pf-gold', 'M62 50Q66 38 78 42Q92 34 86 26Q98 34 91 48Q94 58 84 62Q70 62 62 50Z'], ['pf-gold', 'M42 34Q50 40 58 34L56 46L50 60L44 46Z'], ['pf-gold', 'M37 24L36 13L42 17L46 7L50 14L54 7L58 17L64 13L63 24Q50 18 37 24Z'], ['pf-line', 'M44 29H48M52 29H56M47 42L49 54M53 42L51 54M66 50Q74 44 86 48M68 54Q76 50 88 54M34 53L30 72M46 54L40 72M58 56L56 70M71 60L70 68']],
  JK: [['pf-grey', 'M36 34Q32 12 50 11Q68 12 64 34L58 24H42Z'], ['pf-grey', 'M43 10A7 6 0 1 1 57 10A7 6 0 1 1 43 10Z'], ['pf-gold', 'M57 7L74 2L75 4.5L58 10ZM57 11L76 10V12.5L57 13.5ZM43 7L28 2L27 4.5L42 10Z'], ['pf-pale', 'M45 36H55V48L78 54L74 68L26 72L28 54L45 48Z'], ['pf-pale', 'M40 24Q39 38 50 45Q61 38 60 24Q50 18 40 24Z'], ['pf-grey', 'M56 52L80 53Q86 60 82 67L58 70Z'],
    ['pf-gold', 'M36 56H62V71H36Z'], ['pf-pale', 'M24 73L22 50L30 36Q32 28 36 30L34 42L30 52L34 72Z'], ['pf-line', 'M43 29H48M52 29H57M46 38Q50 41 54 38M49 56V71M40 56V71M58 56V71M36 63L40 59L44.5 63L49 59L53.5 63L58 59L62 63M62 58Q72 58 80 62M31 38L29 46']]
};
// A card's face, after the game's: a number or an Ace has one large rank over one large sign, a J, Q or K its figure, and
// both the small rank and sign in two corners. On the board (small) only what can still be read at that size.
function portauFace(card, suit, small) {
  const NS = 'http://www.w3.org/2000/svg', svg = portauSvg('pt-face' + (suit ? ' pt-suit-' + suit : ''), '0 0 100 140', []);
  const make = (name, attrs, ...kids) => { const n = document.createElementNS(NS, name); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
  const text = (t, x, y, size) => make('text', { x, y, 'font-size': size, 'text-anchor': 'middle' }, t);
  const sign = (x, y, size, cls) => suit ? make('path', { d: PORTAU_SUITS[suit], 'fill-rule': 'evenodd', transform: 'translate(' + (x - size / 2) + ' ' + y + ') scale(' + size / 100 + ')', class: cls || 'pf-suit' }) : '';
  const twice = (...kids) => { const g = make('g', { class: 'pf-half' }, ...kids), low = g.cloneNode(true); low.setAttribute('transform', 'rotate(180 50 70)'); low.setAttribute('class', 'pf-half pf-low'); svg.append(g, low); };
  const figure = PORTAU_FIGURES[card];
  if (figure) twice(make('g', { class: 'pf-figure' }, sign(50, 2, 48, 'pf-halo'), ...figure.map(([c, d]) => make('path', { d, class: c }))));
  // On a very narrow table the figure gives way to its large rank (parts.css).
  if (figure && small) { const plain = text(card === 'JK' ? 'Jk' : card, 50, 94, 80); plain.setAttribute('class', 'pf-plain'); svg.append(plain); }
  if (card === 'JK') twice(...[...'JOKER'].map((l, i) => text(l, 10, 20 + i * (small ? 19 : 14), small ? 20 : 15)));
  else if (figure) twice(text(card, small ? 15 : 12, small ? 32 : 24, small ? 36 : 25), sign(small ? 15 : 12, small ? 37 : 29, small ? 22 : 14));
  else {
    if (!small) twice(text(card, card === '10' ? 14 : 12, 24, 25), sign(card === '10' ? 14 : 12, 29, 14));
    svg.append(suit ? text(card, 50, small ? 62 : 70, small ? 72 : 56) : text(card, 50, small ? 94 : 90, small ? 80 : 62), sign(50, small ? 74 : 77, small ? 58 : 46));
  }
  return svg;
}

// One card. c: { card, how } (engine/portau-replay.js). o: mark ('play' | 'trade'), type (of the play), about (the other
// side's card the advice is about), gone ('played' | 'shuffled' | 'turned in'), last (just put down), who (whose).
function portauCard(c, o) {
  const name = c.card === '?' ? 'a card not read' : PantheonPortauReplay.name(c.card), said = [name];
  if (c.how === 'doubt') said.push('not sure');
  const tag = o.gone || (o.mark === 'play' ? 'play' : o.mark === 'trade' ? 'shuffle' : o.about ? 'watch' : '');
  if (o.mark === 'play') said.push('the coach says play it' + (o.type ? ': ' + PORTAU_TYPES[o.type][0].toLowerCase() : ''));
  else if (o.mark === 'trade') said.push('the coach says shuffle it');
  else if (o.about) said.push('the advice is about this card' + (o.type ? ': ' + PORTAU_TYPES[o.type][0].toLowerCase() : ''));
  if (o.gone) said.push(o.gone);
  const icon = o.mark === 'trade' ? 'trade' : o.mark === 'play' ? o.type || 'play' : o.about ? o.type : null;
  const cls = ['pt-card', c.card === 'JK' ? 'pt-joker' : '', c.card === '?' ? 'pt-unread' : '', c.how === 'doubt' ? 'pt-doubt' : '', o.last ? 'pt-last' : '', o.gone ? 'pt-gone' : '',
    o.mark ? 'pt-mark-' + o.mark : '', o.about ? 'pt-about' : '', icon && PORTAU_TYPES[icon] ? 'pt-type-' + icon : '', o.who ? 'pt-by-' + o.who : ''].filter(Boolean).join(' ');
  return el('div', { class: cls, role: 'img', 'aria-label': said.join(', '), title: said.join(', ') },
    c.card === '?' ? el('b', {}, '?') : portauFace(c.card, portauSuit(c), o.small), c.how === 'doubt' ? el('i', { class: 'pt-ask' }, '?') : null,
    icon ? el('span', { class: 'pt-badge' }, portauIcon(icon)) : null, tag ? el('span', { class: 'pt-tag' }, tag) : null);
}

// A player's picture at the table's left edge, as in the game: the opponent above, you below, each in a thin silver frame;
// round the one whose turn it is a larger, glowing one with small flames at its sides, icy blue for you and red for the
// opponent. Yours is the glyph of the account Pantheon has read (account.summary.glyph), as chosen when it was last read.
// The other player's is not known: a plain figure stands there, or the House's own sign when the game was against it
// (house: true). All but the glyph is drawn here.
const PORTAU_FRAME = 'M34 22H86L98 34V86L86 98H34L22 86V34Z', PORTAU_FRAME_ON = 'M30 14H52L60 6L68 14H90L106 30V52L112 60L106 68V90L90 106H68L60 114L52 106H30L14 90V68L8 60L14 52V30Z';
const PORTAU_FLAMES = 'M4 82Q-10 68 -3 50Q0 58 3 56Q0 44 8 34Q5 48 9 58Q12 72 4 82ZM116 82Q130 68 123 50Q120 58 117 56Q120 44 112 34Q115 48 111 58Q108 72 116 82Z';
const PORTAU_PEOPLE = {
  other: [['pg-back', 'M0 0H100V100H0Z'], ['pg-figure', 'M50 20A17 19 0 1 1 49.9 20ZM14 100Q16 66 50 64Q84 66 86 100Z']],
  house: [['pg-back-house', 'M0 0H100V100H0Z'], ['pg-gold', 'M50 8L55 18L66 14L61 25L72 30H28L39 25L34 14L45 18ZM22 88H78L70 96H30Z'], ['pg-pale', 'M43 32H57V44L50 50L43 44ZM26 20L32 18L44 54L36 58ZM74 20L68 18L56 54L64 58Z'], ['pg-red', 'M36 56L50 50L64 56L72 86H28Z'], ['pg-gold', 'M47 52H53V86H47Z']]
};
const portauOther = g => g && g.house ? 'The House' : (g && g.opponent) || 'Your opponent';
// turn: true, false, or null when nobody's is known (a game that is over).
function portauPlayer(who, turn, house, opponent) {
  const figure = kind => portauSvg('pt-figure', '0 0 100 100', PORTAU_PEOPLE[kind]);
  const glyph = who === 'me' && typeof account !== 'undefined' && account && account.summary ? account.summary.glyph : null, url = glyph ? PantheonPictures.pictureUrl(glyph) : null;
  const pic = el('span', { class: 'pt-portrait' });
  if (url) {
    const img = el('img', { src: url, alt: '', decoding: 'async' });
    img.addEventListener('error', () => pic.replaceChildren(figure('other')), { once: true });
    pic.append(img);
  } else pic.append(figure(who === 'them' && house ? 'house' : 'other'));
  const name = who === 'me' ? 'You' : portauOther({ house, opponent });
  return el('div', { class: 'pt-player' + (turn ? ' pt-player-on' : ''), role: 'img', 'aria-label': name + (turn ? (who === 'me' ? ': your turn' : ': their turn') : '') }, pic,
    portauSvg('pt-frame', '0 0 120 120', turn ? [['pg-glow-3', PORTAU_FRAME_ON], ['pg-glow-2', PORTAU_FRAME_ON], ['pg-ring', PORTAU_FRAME_ON], ['pg-flame', PORTAU_FLAMES], ['pg-thin', PORTAU_FRAME]] : [['pg-thin', PORTAU_FRAME]]),
    ...(turn === null ? [] : [el('span', { class: 'pt-state' }, turn ? 'Playing' : 'Waiting')]));
}

// The table. v: { board: 13 x null | { card, who }, mine, theirs: [{ card, how }] or null, me, them, sure, turn: 'me' |
// 'them' | null, marks, last (slot just filled), house (against the House), opponent (a player's name), gone: { me: [by place], them: [...] } }.
function portauTable(v) {
  const R = PantheonPortauReplay, type = v.marks ? v.marks.type : null, gone = v.gone || {};
  const mineMarks = R.markHand(v.mine, v.marks), about = R.markAbout(v.theirs, v.marks);
  const score = n => (v.sure ? '' : 'about ') + n;
  const hand = (who, cards) => el('div', { class: 'pt-side pt-side-' + who + (v.turn === who ? ' pt-turn' : '') }, portauPlayer(who, v.turn ? v.turn === who : null, v.house, v.opponent),
    el('div', { class: 'pt-who no-names' }, el('span', {}, who === 'me' ? 'You' : portauOther(v)), el('b', {}, score(who === 'me' ? v.me : v.them))),
    el('div', { class: 'pt-hand', role: 'group', 'aria-label': who === 'me' ? 'Your hand' : 'Your opponent\u2019s hand' }, ...(cards && cards.length
      ? cards.map((c, i) => portauCard(c, who === 'me' ? { mark: mineMarks[i], type: mineMarks[i] === 'play' ? type : null, gone: (gone.me || [])[i] } : { about: about[i], type, gone: (gone.them || [])[i] }))
      : [el('p', { class: 'dim' }, 'This hand wasn\u2019t read from the screen.')])));
  const aim = v.marks && v.marks.play && !v.board[v.marks.play.slot] ? v.marks.play.slot : -1;
  const worth = R.worth(v.board);   // each open slot glows by what it gives now, as the game's own do
  return el('div', { class: 'pt-table' }, hand('them', v.theirs),
    el('div', { class: 'pt-board', role: 'group', 'aria-label': 'The board' }, ...v.board.map((c, i) => {
      const rank = PantheonPortau.RANKS[i];
      if (!c) return el('div', { class: 'pt-slot pt-gives-' + worth[i] + (i === aim ? ' pt-aim' : ''), role: 'img', 'aria-label': 'Slot ' + rank + ', empty, gives ' + worth[i] + (i === aim ? ', the coach says play here' : '') },
        portauStar(worth[i]), el('span', { class: 'pt-rank' }, rank), el('span', { class: 'pt-gives' }, '+' + worth[i]));
      return el('div', { class: 'pt-slot pt-filled' }, portauStar(null), portauCard({ card: c.card, how: 'log', suit: c.suit }, { last: i === v.last, who: c.who, small: true }), c.card === 'JK' ? el('span', { class: 'pt-as' }, 'as ' + rank) : null);
    })), hand('me', v.mine));
}

// The marks explained, each icon with its words.
function portauLegend() {
  const row = (icon, name, text) => el('li', {}, el('span', { class: 'pt-key pt-type-' + icon }, portauIcon(icon)), el('span', {}, el('b', {}, name), ' ' + text));
  return el('ul', { class: 'pt-legend' }, ...Object.keys(PORTAU_TYPES).map(t => row(t, PORTAU_TYPES[t][0], PORTAU_TYPES[t][1])), row('trade', 'Shuffle', 'trade this card for a new one (\u22121)'));
}

// What each glow means, by the rules the points are counted by.
function portauGlows() {
  const row = (n, name, text) => el('li', {}, el('span', { class: 'pt-swatch pt-gives-' + n }, portauStar(n), el('span', { class: 'pt-gives' }, '+' + n)), el('span', {}, el('b', {}, name), ' ' + text));
  return el('ul', { class: 'pt-legend pt-glows' }, row(7, 'Bright: midpoint,', 'exactly halfway between the nearest cards'), row(4, 'Dim: between,', 'cards on both sides, nearer to one'), row(2, 'Unlit: open side,', 'no card on one side, always so for A and K'));
}

// The game going on (or the last one), from /api/live's portau. Its hands are the reader's: a Joker or a Jack there is
// not in doubt by the page's rule, as the coach acts on it too; "?" stays "?".
function portauLiveTable(pg) {
  const cards = (h, suits) => (h || []).map((c, i) => ({ card: c, how: c === '?' ? 'none' : 'read', suit: c === '?' || c === 'JK' || !suits || suits.length !== h.length ? null : suits[i] }));
  const board = PantheonPortau.RANKS.map((r, i) => { const s = (pg.board || [])[i]; return s ? { card: s === 'joker' ? 'JK' : r, who: null, suit: s === 'joker' ? null : (pg.boardSuits || [])[i] } : null; });
  return portauTable({ board, mine: cards(pg.mine, pg.mineSuits), theirs: cards(pg.theirs, pg.theirSuits), me: pg.me, them: pg.them, sure: true, turn: pg.on ? (pg.myTurn ? 'me' : 'them') : null, house: !!pg.house, opponent: pg.opponent || null,
    marks: pg.on && pg.myTurn && (pg.advice || []).length ? PantheonPortauReplay.marksOf(pg.advice, pg.marks) : null, last: -1 });
}

function portauGamesButton(titled) {
  return [titled ? null : el('h2', {}, 'Portau'), el('p', {}, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => portauGamesOpen() }, 'Replay a game'))];
}

const PORTAU_OUTCOMES = { won: 'Won', lost: 'Lost', tie: 'Tie', left: 'Ended early' };
// One table of a replay: the hand of the side that moved as it was before the move, with the card that left it marked;
// the other hand as it stood.
function portauFrameView(f, game) {
  const v = { board: f.board, mine: f.mine, theirs: f.theirs, me: f.me, them: f.them, sure: f.sure, turn: f.who || (game && game.first) || null, house: !!(game && game.house), opponent: (game && game.opponent) || null, marks: f.who === 'me' ? f.marks : null, last: f.do === 'play' ? f.slot : -1, gone: {} };
  if (!f.who || !f.before) return v;
  v[f.who === 'me' ? 'mine' : 'theirs'] = f.before;
  const one = f.do === 'play' ? f.before.findIndex(c => c.played) : f.do === 'trade' && f.out ? f.before.indexOf(f.out) : -1;
  v.gone[f.who] = f.before.map((c, i) => f.do === 'turnin' ? 'turned in' : i === one ? (f.do === 'play' ? 'played' : 'shuffled') : '');
  return v;
}

function portauSummary(s, frames) {
  const F = PantheonFormat, side = (name, x) => el('tr', {}, el('th', { scope: 'row' }, name), ...[x.score, x.plays, x.sevens, x.fours, x.twos, x.jokers, x.taken, x.trades, x.turnins].map(n => el('td', {}, String(n))));
  const t = s.turning === null ? null : frames[s.turning];
  return el('div', { class: 'pt-summary' },
    el('p', {}, el('b', {}, PORTAU_OUTCOMES[s.outcome] + ' ' + s.me.score + '\u2013' + s.them.score), ' in ' + F.plural(s.turns, 'turn') + (s.ms ? ', ' + Math.max(1, Math.round(s.ms / 60000)) + ' min' : '') + '.' +
      (t ? ' ' + (s.outcome === 'won' ? 'You' : 'Your opponent') + ' took the lead for good on turn ' + t.turn + '.' : '') +
      (s.advised ? ' You did what the coach said in ' + s.followed + ' of ' + s.advised + ' moves.' : '')),
    s.sure ? null : el('p', { class: 'dim' }, 'A card of this game wasn\u2019t seen, so the scores are close but may be off.'),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, ...['', 'Score', 'Cards played', 'For 7', 'For 4', 'For 2', 'Jokers played', 'Jokers taken back', 'Cards shuffled', 'Hands turned in'].map(h => el('th', { scope: 'col' }, h))),
      side('You', s.me), side('Your opponent', s.them))));
}

// Who you played and how it ended, for the games' window. key: the account's; ask: api, or a test's own.
async function portauRecordView(key, ask) {
  const box = el('div', { class: 'pt-record' }, el('p', { class: 'dim', role: 'status' }, 'Reading the record\u2026'));
  const day = t => typeof formatLocal === 'function' ? formatLocal(t) : new Date(t).toISOString(), score = n => n.toFixed(1);
  const load = async () => {
    let rows;
    try { rows = PantheonPortauReplay.record((await ask('/api/account/portau-record?key=' + key)).rows); }
    catch (e) { box.replaceChildren(el('p', { role: 'alert' }, 'The record couldn\u2019t be read. ', el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: load }, 'Try again'))); return; }
    if (!rows.length) { box.replaceChildren(el('p', { class: 'dim' }, 'Nobody on the record yet. Each game you finish from now on is added.')); return; }
    const remove = async (who, name, said) => {
      if (!confirm('Take ' + said + ' out of the record? This cannot be undone. The games can still be replayed, without the name.')) return;
      try { await ask('/api/account/portau-record/remove', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ key, who, name: name || '' }) }); await load(); }
      catch (e) { box.prepend(el('p', { role: 'alert' }, 'That couldn\u2019t be taken out. Try again.')); }
    };
    const row = x => {
      const name = x.who === 'name' ? x.name : x.who === 'house' ? 'The House' : 'Name not known';
      return el('tr', {}, el('th', { scope: 'row', class: x.who === 'unknown' ? 'dim' : 'no-names' }, name), ...[x.games, x.won, x.lost, x.tie, x.left].map(n => el('td', {}, String(n))),
        el('td', {}, x.mine === null ? '\u2013' : score(x.mine) + '\u2013' + score(x.theirs)), el('td', {}, day(x.last)),
        el('td', {}, el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-label': 'Take ' + name + ' out of the record', onclick: () => remove(x.who, x.name, x.who === 'unknown' ? 'the games with no name' : name) }, 'Remove')));
    };
    box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, ...['Opponent', 'Games', 'Won', 'Lost', 'Tied', 'Ended early', 'Average score', 'Last played', ''].map(h => el('th', { scope: 'col' }, h))), ...rows.map(row))),
      el('p', { class: 'dim' }, 'The record stays on this PC. A game that ended early counts as neither won nor lost. A player who changes their name shows up as a new one.'),
      el('p', {}, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => remove('all', '', 'everyone') }, 'Clear the record')));
  };
  await load();
  return box;
}

// The games kept, in a window over the page: pick one, then step, slide or play through it.
async function portauGamesOpen(ask) {
  const status = el('p', { class: 'dim', role: 'status' }, 'Reading your games\u2026'), body = el('div', { class: 'pt-body' });
  const pick = el('select', { class: 'field', 'aria-label': 'Game', hidden: '' });
  let timer = 0, record = false;
  const who = el('button', { class: 'btn btn-secondary btn-small', type: 'button', hidden: '', 'aria-pressed': 'false', onclick: () => turnTo(!record) }, 'Who you played');
  const stop = () => { if (timer) clearInterval(timer); timer = 0; };
  const close = () => { stop(); dlg.close(); dlg.remove(); };
  const dlg = el('dialog', { class: 'trail-dialog pt-dialog', 'aria-label': 'Portau games' }, el('div', { class: 'trail-box' },
    el('div', { class: 'share-head' }, el('h2', {}, 'Portau games'), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: close }, 'Close')), el('div', { class: 'pt-pick' }, pick, who), status, body));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  let games = null;
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  try { games = meta || ask ? (await (ask || api)('/api/account/portau-games?key=' + (meta ? meta.key : ''))).rows || [] : []; }
  catch (e) {
    status.textContent = 'Your games couldn\u2019t be read. ';
    status.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { close(); portauGamesOpen(ask); } }, 'Try again'));
    return dlg;
  }
  if (!games.length) {
    status.textContent = meta || ask ? 'No games kept yet. Pantheon keeps each game of Portau you play while it runs, from this version on.' : 'Load your account first: the games are kept with it.';
    return dlg;
  }
  status.textContent = '';
  games = games.slice().reverse();
  pick.hidden = false;
  pick.append(...games.map((g, i) => el('option', { value: String(i) }, (typeof formatLocal === 'function' ? formatLocal(g.startedAt) : new Date(g.startedAt).toISOString()) + ' \u00b7 ' + (PORTAU_OUTCOMES[g.outcome] || 'Over') + ' ' + g.me + '\u2013' + g.them + (g.house || g.opponent ? ' against ' + portauOther(g) : ''))));
  const show = game => {
    stop();
    const R = PantheonPortauReplay, built = R.build(game), frames = built.frames, last = frames.length - 1;
    let at = 0;
    const table = el('div', { class: 'pt-stage' }), said = el('p', { class: 'pt-said', 'aria-live': 'polite' }), coach = el('div', { class: 'pt-coach' });
    const slide = el('input', { type: 'range', min: '0', max: String(last), step: '1', value: '0', 'aria-label': 'Move' });
    const button = (text, label, go) => el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-label': label, onclick: go }, text);
    const playBtn = button('Play', 'Play the game through', () => { if (timer) { stop(); paint(); return; } if (at >= last) at = 0; timer = setInterval(() => { if (at >= last || !dlg.isConnected) { stop(); paint(); } else to(at + 1, true); }, 1500); paint(); });
    const back = button('Back', 'The move before', () => to(at - 1)), next = button('Next', 'The next move', () => to(at + 1));
    // The moves, a line each, by turn.
    const rows = frames.slice(1).map(f => el('li', {}, el('button', { type: 'button', class: 'pt-move pt-move-' + f.who, onclick: () => to(f.n) },
      el('span', { class: 'pt-turn-no' }, f.turn !== frames[f.n - 1].turn ? String(f.turn) : ''), el('span', {}, R.words(f)), el('span', { class: 'pt-at' }, f.me + '\u2013' + f.them))));
    const moves = el('ol', { class: 'pt-moves', 'aria-label': 'The moves' }, ...rows);
    const paint = () => {
      const f = frames[at];
      table.replaceChildren(portauTable(portauFrameView(f, game)));
      said.textContent = (f.turn ? 'Turn ' + f.turn + '. ' : '') + R.words(f) + (f.do === 'play' && f.got && f.got.length ? '. Drew ' + f.got.map(c => R.name(c.card) + (c.how === 'doubt' ? ' (not sure)' : '')).join(', ') : '') + '.';
      coach.replaceChildren(...(f.tip ? [el('b', {}, 'The coach said' + (f.followed === true ? ' (and you did)' : f.followed === false ? ' (you did something else)' : '') + ':'), ' ' + f.tip.join(' ')] : []));
      slide.value = String(at); slide.setAttribute('aria-valuetext', 'Move ' + at + ' of ' + last);
      back.disabled = at === 0; next.disabled = at === last; playBtn.textContent = timer ? 'Pause' : 'Play';
      rows.forEach((li, i) => { const on = i + 1 === at; li.classList.toggle('now', on); if (on) li.firstChild.setAttribute('aria-current', 'step'); else li.firstChild.removeAttribute('aria-current'); });
      const now = rows[at - 1]; if (now && moves.clientHeight) { const top = now.offsetTop - moves.offsetTop; if (top < moves.scrollTop || top + now.offsetHeight > moves.scrollTop + moves.clientHeight) moves.scrollTop = top - moves.clientHeight / 2; }
    };
    const to = (n, playing) => { if (!playing) stop(); at = Math.max(0, Math.min(last, n)); paint(); };
    slide.addEventListener('input', () => to(Number(slide.value)));
    dlg.onkeydown = e => { if (e.target === slide || e.target === pick || e.altKey || e.ctrlKey || e.metaKey) return; if (e.key === 'ArrowRight') { e.preventDefault(); to(at + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); to(at - 1); } };
    body.replaceChildren(portauSummary(R.summary(game, built), frames),
      el('div', { class: 'pt-replay' }, el('div', { class: 'pt-main' }, table, el('div', { class: 'pt-bar' }, playBtn, back, slide, next), said, coach), moves),
      portauGlows(), ...(built.hands ? [portauLegend(), el('p', { class: 'dim' }, 'Cards put down are from the game\u2019s log. The hands were read from the screen: a dashed card with a small ? may be wrong, and a ? wasn\u2019t read.')] : [el('p', { class: 'dim' }, 'The hands weren\u2019t read in this game: that needs Read the game\u2019s screen on while you play. The cards put down are from the game\u2019s log.')]));
    paint();
  };
  const turnTo = async on => {
    stop(); record = on; who.setAttribute('aria-pressed', String(on)); who.textContent = on ? 'Back to the games' : 'Who you played'; pick.hidden = on; dlg.onkeydown = null;
    if (!on) { show(games[Number(pick.value)]); return; }
    const view = await portauRecordView(meta ? meta.key : '', ask || api);
    if (record) body.replaceChildren(view);
  };
  who.hidden = false;
  pick.addEventListener('change', () => show(games[Number(pick.value)]));
  show(games[0]);
  return dlg;
}
