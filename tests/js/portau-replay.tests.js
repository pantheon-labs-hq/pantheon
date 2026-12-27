// Tests for a Portau game set out again move by move (app/js/engine/portau-replay.js) and its table (portau-table.js).
// Games and hands are made up.
'use strict';

(function (T) {
  const R = window.PantheonPortauReplay;
  const cards = (hand) => (hand || []).map((c) => c.card + ({ log: '!', doubt: '~' }[c.how] || '')).join(' ');
  const look = (at, who, text) => ({ at, who, cards: text.split(' ') });
  // First card 5. Me: 7 on 7, one card shuffled, a Joker on 6. Them: the hand turned in, then 6 takes the Joker back.
  const game = () => ({ startedAt: 1000, endedAt: 121000, outcome: 'won', first: 'me', start: 4,
    steps: [{ at: 10000, who: 'me', do: 'play', card: '7', slot: 6 }, { at: 20000, who: 'them', do: 'turnin' }, { at: 30000, who: 'me', do: 'trade' },
      { at: 35000, who: 'me', do: 'play', card: 'JK', slot: 5 }, { at: 45000, who: 'them', do: 'play', card: '6', slot: 5 }],
    looks: [look(2000, 'me', '7 7 2 9'), look(2000, 'them', '5 7 5 7'), look(10700, 'me', '7 2 9'), look(12000, 'me', '7 2 9 4'), look(21500, 'them', '6 9 9 K'), look(31500, 'me', 'JK 2 9 4'),
      look(36000, 'me', '2 9 4'), look(37500, 'me', '2 9 4 Q'), look(46500, 'them', '9 9 K JK')],
    tips: [{ at: 5000, lines: ['Play 7 on 7: +2 (one side only).', 'Offensive: the most points this turn.'] }, { at: 25000, lines: ['Trade first: 7 (7 is filled).', 'Then play 9 on 9: +2 (one side only).', 'Offensive: the most points this turn.'] },
      { at: 33000, lines: ['Play Joker on 6: +7 (midway between 5 and 7).', 'Offensive: the most points this turn.'] }] });

  T('portau replay: every move is a table of its own: a card played, one shuffled for another, a hand turned in, a Joker taken back, with the scores', () => {
    const b = R.build(game()), w = b.frames.map(R.words);
    return b.frames.length === 6 && w[1] === 'You played a 7: +2' && w[2] === 'Your opponent turned in the whole hand and drew a 6, a 9, a 9, a K' && w[3] === 'You shuffled a 7 for a Joker: \u22121'
      && w[4] === 'You played a Joker on 6: +7' && /^Your opponent put a 6 in the Joker/.test(w[5]) && b.frames.map((f) => f.me + '-' + f.them).join() === '0-0,2-0,2-0,1-0,8-0,8-0'
      && b.frames[4].board[5].card === 'JK' && b.frames[5].board[5].card === '6' && b.frames[3].board[5] === null && b.frames.map((f) => f.turn).join() === '0,1,2,3,3,4';
  });

  T('portau replay: a card the log says was played mends a hand misread, and stands in doubt in the hands before', () => {
    const g = game();
    // The Joker drawn at 30 s was read as a J; and in another game the 7 was not read at all.
    g.looks[5] = look(31500, 'me', 'J 2 9 4');
    const b = R.build(g), h = game(); h.looks[0] = look(2000, 'me', '? A 2 9');
    const c = R.build(h).frames[1];
    return cards(b.frames[4].before) === 'JK! 2 9 4' && /for a Joker/.test(R.words(b.frames[3])) && cards(c.before) === '7! A 2 9' && c.before[0].played;
  });

  T('portau replay: nothing is guessed: readings that differ, a J or Joker the log has not named, and a fifth copy are in doubt; an unread card stays "?"', () => {
    const g = game();
    g.looks.push(look(38500, 'me', '2 10 4 Q'));                                  // 9, then 10 in the same place
    const a = cards(R.build(g).frames[4].mine), h = game(); h.looks = h.looks.filter((l) => l.at < 31000 || l.who === 'them');
    const unread = R.build(h).frames, five = game();
    five.looks[1] = look(2000, 'them', '5 5 5 5');
    const n = R.build(game()).frames[5].theirs;
    return a === '2 10~ 4 Q' && R.words(unread[3]) === 'You shuffled a card: \u22121' && unread[3].mine.concat(unread[4].mine).every((c) => c.how !== 'read')
      && cards(R.build(five).frames[0].theirs) === '5~ 5~ 5~ 5~' && cards(n) === '9 9 K JK~';
  });

  T('portau replay: the cards in a hand have the suits read from the screen: the right one of two alike is played or shuffled, readings that differ and a second card of one suit give none', () => {
    const suits = (h) => h.map((c) => (Number.isInteger(c.suit) ? c.suit : '?')).join('');
    const g = game(), set = (i, s) => { g.looks[i].suits = s; };
    set(0, '0123'); set(2, '023'); set(3, '1230'); set(5, '?230'); g.steps[0].suit = 1; set(1, '012?'); set(4, '3012');
    const b = R.build(g).frames, one = b[1].before, two = portauFrameView(b[1], g);
    // Two 7s in hand, the log says the one of leaves was played: the one of moons stays.
    const h = game(); h.looks[0].suits = '0123'; h.looks.splice(1, 0, Object.assign(look(3000, 'me', '7 7 2 9'), { suits: '0?13' })); const differ = R.build(h).frames[0].mine;
    const t = game(); t.steps = [{ at: 30000, who: 'me', do: 'trade' }]; t.looks = [Object.assign(look(2000, 'me', '7 7 2 9'), { suits: '0123' }), Object.assign(look(31500, 'me', '7 7 2 9'), { suits: '0323' })];
    const s = R.build(t).frames[1], sv = portauFrameView(s, t), again = game(); again.looks[0].suits = '2222'; again.looks[1].suits = '???2'; const both = R.build(again).frames[0];
    return suits(one) === '0123' && one[1].played && !one[0].played && two.gone.me.join() === ',played,,' && suits(b[4].before) === '?230' && suits(differ) === '?1?3' && s.out.suit === 1 && s.got[0].suit === 3 && sv.gone.me.join() === ',shuffled,,'
      && R.words(s) === 'You shuffled a 7 for a 7: \u22121' && suits(both.mine) === '??22' && suits(R.build(game()).frames[0].mine) === '????';
  });

  T('portau table: the game going on shows the suits read of both hands, and none that do not fit the hand', () => {
    const pg = { on: true, myTurn: true, me: 0, them: 0, board: ['card', 'joker', 'card'], boardSuits: [3, 1, -1], mine: ['7', 'JK', '?', '9'], mineSuits: ['moon', 'leaf', 'star', '?'], theirs: ['4', '5'], theirSuits: ['star'], advice: [] };
    const of = (who) => [...portauLiveTable(pg).querySelectorAll('.pt-side-' + who + ' .pt-card')].map((c) => (/pt-suit-(\w+)/.exec((c.querySelector('.pt-face') || c).getAttribute('class')) || ['', '-'])[1]).join();
    return of('me') === 'moon,-,-,-' && of('them') === '-,-' && [...portauLiveTable(pg).querySelectorAll('.pt-board .pt-face')].map((f) => (/pt-suit-(\w+)/.exec(f.getAttribute('class')) || ['', '-'])[1]).join() === 'clover,-,-';
  });

  T('portau replay: a game whose hands were not read, one whose first card was not seen, and a card the log did not name still replay, and say so', () => {
    const g = game(); g.looks = []; g.tips = [];
    const b = R.build(g), h = game(); h.start = -1;
    const c = R.build(h), k = game(); k.steps[0].card = null; k.steps[0].slot = -1;
    const d = R.build(k);
    return !b.hands && b.frames[4].me === 8 && b.frames[1].mine === null && !c.sure && !R.summary(h, c).sure && !d.sure && /log didn\u2019t name/.test(R.words(d.frames[1])) && R.build({ startedAt: 1, steps: [] }).frames.length === 1;
  });

  T('portau replay: the summary counts plays, shuffles, turned-in hands and Jokers, names the move that decided it, and how often the coach was followed', () => {
    const g = game(), s = R.summary(g);
    return s.outcome === 'won' && s.turns === 4 && s.ms === 120000 && s.me.score === 8 && s.me.sevens === 1 && s.me.twos === 1 && s.me.trades === 1 && s.me.jokers === 1 && s.them.turnins === 1 && s.them.taken === 1
      && s.turning === 1 && s.advised === 3 && s.followed === 3;
  });

  T('portau replay: the marks come from the coach when it gives them, else from its words; a card in doubt or not read gets none', () => {
    const hand = (t) => t.split(' ').map((x) => (x.endsWith('~') ? { card: x.slice(0, -1), how: 'doubt' } : { card: x, how: x === '?' ? 'none' : 'read' }));
    const said = R.marksOf(['Trade first: 3 (3 is filled), Joker (a second Joker).', 'Then play 10 on 10: +4 (between 7 and K).', 'Defensive: it is.']);
    const given = R.marksOf(['Play 2 on 2: +2 (one side only).'], { play: { card: 'Q', slot: 11 }, trade: '5', turnin: false, type: 'blocking', about: { card: 'Q', slot: 11 } });
    return said.type === 'defensive' && said.trade.join() === '3,JK' && said.play.slot === 9 && R.markHand(hand('3 10 3 JK~'), said).join() === 'trade,play,,'
      && given.type === 'blocking' && R.markHand(hand('Q~ 5 ? Q'), given).join() === ',trade,,play' && R.markAbout(hand('9 Q~ Q Q'), given).join() === 'false,false,true,false'
      && R.marksOf(['No card can be placed: trade all & end turn.']).turnin && !R.marksOf(['2 of your cards were not read. If one is a Joker or 2, play it; else trade all & end turn.']).turnin
      && R.markHand(hand('3 4'), null).join() === ',';
  });

  T('portau table: each open slot glows by what it gives under the coach\u2019s rule: 7 halfway, 4 between, 2 with a side open; the coach\u2019s slot is told', () => {
    const board = window.PantheonPortau.RANKS.map((r) => (r === 'A' || r === '5' ? { card: r, who: null } : r === '8' ? { card: 'JK', who: 'me' } : null));
    const t = portauTable({ board, mine: [{ card: '3', how: 'read' }], theirs: null, me: 0, them: 0, sure: true, turn: 'me', marks: { play: { card: '3', slot: 2 }, trade: [], type: 'setup', about: [] }, last: -1 });
    const slots = [...t.querySelectorAll('.pt-slot')], of = (n) => slots.map((s, i) => (s.classList.contains('pt-gives-' + n) ? window.PantheonPortau.RANKS[i] : '')).join('');
    return R.worth(board).join() === ',4,7,4,,4,4,0,2,2,2,2,2' && of(7) === '3' && of(4) === '2467' && of(2) === '910JQK' && slots[2].classList.contains('pt-aim') && /gives 7, the coach says play here/.test(slots[2].getAttribute('aria-label'))
      && !!t.querySelector('.pt-type-setup .pt-icon-setup');
  });

  T('portau table: a card shows its suit only when it is known, in its colour and with its sign; else no sign at all; a Joker has none', () => {
    const face = (card, suit) => portauCard({ card, how: 'log', suit }, {}).querySelector('.pt-face');
    const signs = (f) => f.querySelectorAll('.pf-suit').length, moon = face('7', 'moon'), none = face('7', null), odd = face('7', 9), k = face('K', 'leaf'), jk = face('JK', null);
    return moon.classList.contains('pt-suit-moon') && signs(moon) === 3 && signs(none) === 0 && !/pt-suit/.test(none.getAttribute('class')) && signs(odd) === 0 && [0, 1, 2, 3].map((n) => face('7', n).getAttribute('class').split('pt-suit-')[1]).join() === 'moon,leaf,star,clover'
      && signs(k) === 2 && !!k.querySelector('.pf-figure') && !none.querySelector('.pf-figure') && signs(jk) === 0 && !!jk.querySelector('.pf-figure')
      && portauCard({ card: '?', how: 'none' }, {}).querySelector('.pt-face') === null;
  });

  T('portau table: both players stand at the left, and the glowing frame is round the one whose turn it is, from who began on; the House by its name', () => {
    const on = (t) => [...t.querySelectorAll('.pt-player')].map((x) => (x.querySelector('.pg-ring') ? 'on' : '-') + ':' + x.getAttribute('aria-label')).join('|');
    const g = game(), f = R.build(g).frames, at = (i, more) => on(portauTable(portauFrameView(f[i], Object.assign({}, g, more))));
    const none = portauFrameView(f[0], Object.assign({}, g, { first: null }));
    return at(0, { first: 'them' }) === 'on:Your opponent: their turn|-:You' && at(1) === '-:Your opponent|on:You: your turn' && at(2, { house: true }) === 'on:The House: their turn|-:You'
      && none.turn === null && !portauTable(none).querySelector('.pg-ring, .pt-state');
  });

  T('portau table: the window steps through a game, marks what the coach called for and what left the hand, and runs nothing once closed', async () => {
    const dlg = await portauGamesOpen(async () => ({ rows: [game()] }));
    try {
      const press = (t) => [...dlg.querySelectorAll('button')].find((b) => b.textContent === t).click(), said = () => dlg.querySelector('.pt-said').textContent;
      const first = said(); press('Next');
      const played = dlg.querySelectorAll('.pt-gone').length === 1 && /coach says play it: offensive, played/.test(dlg.querySelector('.pt-gone').getAttribute('aria-label')) && /You played a 7/.test(said());
      press('Next');
      const turned = dlg.querySelectorAll('.pt-side-them .pt-gone').length === 4;
      press('Next');
      const shuffled = !!dlg.querySelector('.pt-mark-trade.pt-gone') && dlg.querySelectorAll('.pt-moves .now').length === 1;
      return /as the game began/.test(first) && played && turned && shuffled && dlg.querySelectorAll('.pt-board .pt-slot').length === 13 && dlg.querySelectorAll('.pt-move').length === 5;
    } finally { dlg.close(); dlg.remove(); }
  });

  T('portau record: one row an opponent, the last played first; a game that ended early is neither won nor lost and leaves the averages alone', () => {
    const row = (startedAt, name, outcome, me, them, house) => ({ startedAt, name, house: !!house, outcome, me, them });
    const r = R.record([row(1, 'MadeUpOne', 'won', 20, 10), row(2, null, 'lost', 5, 9, true), row(3, 'madeupone', 'left', 3, 2), row(4, null, 'tie', 7, 7), row(5, 'MadeUpTwo', 'left', 1, 1), row(6, 'MadeUpOne', 'lost', 10, 15)]);
    return r.map((x) => [x.who, x.name, x.games, x.won, x.lost, x.tie, x.left, x.mine, x.theirs].join(',')).join('|') === 'name,MadeUpOne,3,1,1,0,1,15,12.5|name,MadeUpTwo,1,0,0,0,1,,|unknown,,1,0,0,1,0,7,7|house,,1,0,1,0,0,5,9' && R.record(null).length === 0;
  });
  T('portau record: the games\u2019 window shows who was played, takes one out after a yes, and goes back to the games', async () => {
    let rows = [{ startedAt: 1, name: 'MadeUpOne', house: false, outcome: 'won', me: 20, them: 10 }, { startedAt: 2, name: null, house: true, outcome: 'left', me: 2, them: 0 }];
    const sent = [], had = window.confirm;
    const ask = async (path, o) => { if (o) { sent.push(path + ' ' + o.body); rows = rows.slice(1); return { removed: 1 }; } return { rows: /portau-record/.test(path) ? rows : [Object.assign(game(), { opponent: 'MadeUpOne' })] }; };
    const dlg = await portauGamesOpen(ask), tick = () => new Promise((r) => setTimeout(r, 20));
    try {
      const press = (t) => [...dlg.querySelectorAll('button')].find((b) => b.textContent === t).click();
      const named = /against MadeUpOne/.test(dlg.querySelector('select').textContent) && /MadeUpOne/.test(dlg.querySelector('.pt-side-them .pt-who').textContent);
      press('Who you played'); await tick();
      const shown = [...dlg.querySelectorAll('.pt-record tbody th[scope=row], .pt-record th[scope=row]')].map((x) => x.textContent);
      window.confirm = () => false; press('Remove'); await tick(); const kept = sent.length === 0;
      window.confirm = () => true; dlg.querySelector('[aria-label="Take MadeUpOne out of the record"]').click(); await tick();
      const left = dlg.querySelector('.pt-record').textContent; press('Back to the games');
      return named && shown.includes('The House') && shown.includes('MadeUpOne') && kept && sent.length === 1 && /"who":"name","name":"MadeUpOne"/.test(sent[0]) && !/MadeUpOne/.test(left) && !!dlg.querySelector('.pt-replay') && !dlg.querySelector('.pt-record');
    } finally { window.confirm = had; dlg.close(); dlg.remove(); }
  });

  T('portau table: no games yet, and a list that can\u2019t be read, are said in words', async () => {
    const none = await portauGamesOpen(async () => ({ rows: [] })), bad = await portauGamesOpen(async () => { throw new Error('HTTP 500'); });
    const a = none.textContent, b = bad.textContent;
    for (const d of [none, bad]) { d.close(); d.remove(); }
    return /No games kept yet/.test(a) && /couldn\u2019t be read/.test(b) && /Try again/.test(b);
  });
})(window.PantheonTest);
