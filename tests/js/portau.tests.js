// Tests for the Portau advice (app/js/engine/portau.js). Boards and hands are made up.
'use strict';

(function (T) {
  const P = window.PantheonPortau;
  // A board from the slots that are filled: { 'A': 'card', '7': 'joker', ... }.
  function board(filled) {
    const b = [];
    for (let i = 0; i < 13; i++) b.push(filled[P.RANKS[i]] || null);
    return b;
  }

  T('portau: a card scores 2 with one side filled, 4 with both, 7 at a midpoint; A and K have one side', () => {
    const b = board({ A: 'card', 7: 'card' });
    return P.points(b, 3) === 7 && P.points(b, 4) === 4 && P.points(b, 9) === 2 && P.points(b, 12) === 2
      && P.points(b, 0) === null && P.points(board({ 2: 'joker', 6: 'card' }), 2) === 4 && P.points(board({ 2: 'joker', 6: 'card' }), 3) === 7;
  });

  T('portau: a Joker goes on any empty slot; a real card takes a Joker on its slot back (0 points, the Joker to its hand)', () => {
    const b = board({ 5: 'joker', 9: 'card' });
    const list = P.plays(b, ['5', 'JK', '9']);
    const take = list.find((p) => p.card === '5');
    const after = P.apply(b, ['5', 'JK', '9'], take);
    return take.capture && take.points === 0 && list.filter((p) => p.card === 'JK').length === 11 && !list.some((p) => p.card === '9')
      && after.board[4] === 'card' && after.hand.filter((c) => c === 'JK').length === 2;
  });

  T('portau: the look-ahead on counts gives the scores of the version on copied boards (six made-up tables, both sides to move)', () => {
    const b = (text) => text.split('').map((c) => (c === 'c' ? 'card' : c === 'j' ? 'joker' : null));
    const cases = [
      ['......c......', 'JK JK 5 A', 'JK 9 K 2', 0.8071384864055021, 4.253562499999999],
      ['.............', 'JK 4 9 10', 'Q 9 7 4', 1.5735624999999998, 2.508562499999999],
      ['............c', '7 Q JK 9', 'J 6 JK 7', -1.8512917511366542, 1.745],
      ['..j......c...', '9 2 2 JK', '8 7 JK Q', -4.127638586956519, 2.045],
      ['.....c.......', '8 JK 6 5', '2 4 7 JK', -2.431988899167437, 1.745],
      ['...c......j..', '7 2 JK JK', 'JK 8', -0.009361599564282846, 4.808562499999999]
    ];
    return cases.every(([board, mine, theirs, one, two]) => Math.abs(P.search(b(board), mine.split(' '), theirs.split(' '), 3, false, { cost: 1, n: 2 }) - one) < 1e-9
      && Math.abs(P.search(b(board), mine.split(' '), theirs.split(' '), 3, true, null) - two) < 1e-9);
  });

  T('portau: take the 7 when holding the midpoint card', () => {
    const a = P.advise({ board: board({ 3: 'card', 9: 'card' }), mine: ['6', '2', 'Q', 'K'], theirs: ['4', '5', 'J', 'A'], myTurn: true });
    return a.play.card === '6' && a.play.points === 7 && /midway between 3 and 9/.test(a.lines.join(' '));
  });

  T('portau: no play that opens a midpoint the other side holds the card for', () => {
    // 5 beside 3 opens 4 (1-1); the opponent holds a 4. 8 scores the same 2 and opens nothing.
    const a = P.advise({ board: board({ 3: 'card' }), mine: ['5', '8', 'K', 'A'], theirs: ['4', 'Q', 'Q', '2'], myTurn: true });
    return a.play.card !== '5';
  });

  T('portau: a warning when the chosen play still hands over a 7', () => {
    // Only the 5 can be placed, and it opens 4 for the opponent.
    const a = P.advise({ board: board({ 3: 'card', 8: 'card', 9: 'card', 10: 'card', J: 'card', Q: 'card', K: 'card', A: 'card', 2: 'card' }), mine: ['5', 'Q', 'K', '9'], theirs: ['4', 'Q', '9', '10'], myTurn: true });
    return a.play.card === '5' && a.warnings.some((w) => /opens 4 for 7/.test(w));
  });

  T('portau: trade dead cards first, but not one drawn earlier this turn', () => {
    const b = board({ 10: 'card', Q: 'card' });
    const a = P.advise({ board: b, mine: ['10', 'Q', '6', '3'], theirs: ['A', 'A', '2', '2'], myTurn: true });
    const l = P.advise({ board: b, mine: ['10', 'Q', '6', '3'], theirs: ['A', 'A', '2', '2'], myTurn: true, locked: ['Q'] });
    return a.trades.map((t) => t.card).sort().join() === '10,Q' && /Trade first: 10/.test(a.lines[0])
      && l.trades.map((t) => t.card).join() === '10' && l.notes.some((n) => /Q was just drawn/.test(n));
  });

  T('portau: a second copy of the card being played is traded before the play', () => {
    const a = P.advise({ board: board({ 3: 'card', 9: 'card' }), mine: ['6', '6', 'Q', 'K'], theirs: ['4', '5', 'J', 'A'], myTurn: true });
    return a.play.card === '6' && a.trades.some((t) => t.card === '6' && /second 6/.test(t.why));
  });

  T('portau: a Joker where the opponent holds that card is flagged; a Joker counts as a 7 anywhere a midpoint is open', () => {
    const a = P.advise({ board: board({ 2: 'card', 6: 'card', 7: 'card', 8: 'card', 9: 'card', 10: 'card', J: 'card', Q: 'card', K: 'card', A: 'card' }), mine: ['JK', 'Q', 'Q', 'K'], theirs: ['4', '5', '5', '9'], myTurn: true });
    // 3, 4, 5 open: 4 is midway between 2 and 6.
    return a.play.card === 'JK' && a.play.slot === 3 && a.play.points === 7 && a.warnings.some((w) => /holds a 4/.test(w));
  });

  T('portau: on the opponent\'s turn, the 7s it can take', () => {
    const a = P.advise({ board: board({ 3: 'card', 9: 'card' }), mine: ['2'], theirs: ['6', 'K'], myTurn: false });
    return a.play === null && a.lines[0] === 'Your opponent to play.' && /7 on 6/.test(a.lines[1]);
  });

  T('portau: log card ids: 1-52 are four suits of A..K, 53-56 Jokers', () => {
    return P.cardOfId(39) === 'K' && P.cardOfId(24) === 'J' && P.cardOfId(49) === '10' && P.cardOfId(28) === '2'
      && P.cardOfId(1) === 'A' && P.cardOfId(56) === 'JK' && P.cardOfId(53) === 'JK' && P.cardOfId(0) === null && P.cardOfId('nil') === null;
  });

  T('portau: unseen cards: four of each, less the board and both hands', () => {
    const u = P.unseen(board({ 5: 'card', 6: 'joker' }), ['5', 'JK'], ['5', 'K']);
    return u.left['5'] === 1 && u.left.JK === 2 && u.left.K === 3 && u.total === 56 - 6;
  });
  T('portau: a 7 only you can fill now is taken, not held, when the opponent can trade a dead card to draw for it', () => {
    // J is midway between 10 and Q; the opponent's second K is dead, so it can trade it for a draw (a J or a Joker).
    const a = P.advise({ board: board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 6: 'joker', 7: 'card', 8: 'card', 9: 'card', 10: 'card', Q: 'card' }),
      mine: ['K', 'K', 'J', 'J'], theirs: ['K', 'K', 'Q', '5'], myTurn: true });
    return a.play.card === 'J' && a.play.points === 7;
  });

  T('portau: the note on a slot only you can fill gives the odds that a draw gives the opponent one', () => {
    const a = P.advise({ board: board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 6: 'joker', 7: 'card', 9: 'card', 10: 'card' }),
      mine: ['K', 'K', 'J', 'Q'], theirs: ['2', 'K', 'K', '10'], myTurn: true });
    return a.notes.some((n) => /Only you can fill (\w+, )*J(, \w+)* now \(a \d+% chance each draw gives your opponent one\)/.test(n));
  });

  T('portau: at the end a Joker takes the slot anyone can fill, and the card only you hold waits (game 15)', () => {
    // Open 8 and Q, both midpoints; I hold the Q and a Joker, the other side three dead cards to trade for an 8.
    // A Joker left in hand when the board fills is worth nothing, and three draws find an 8 more often than one.
    const a = P.advise({ board: board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'card', 7: 'card', 9: 'card', 10: 'card', J: 'joker', K: 'card' }),
      mine: ['Q', '4', '4', 'JK'], theirs: ['A', 'A', 'J', '5'], myTurn: true, score: 19, theirScore: 23 });
    return a.play.card === 'JK' && a.play.slot === 7;
  });

  T('portau: no trades before the card that fills the board (the game ends with it)', () => {
    const a = P.advise({ board: board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'joker', 7: 'card', 8: 'card', 9: 'card', 10: 'joker', J: 'card', Q: 'card' }),
      mine: ['A', 'JK', '9', '7'], theirs: ['2', '3', 'Q', 'K'], myTurn: true, score: 30, theirScore: 19 });
    return a.play.slot === 12 && a.trades.length === 0;
  });
  T('portau: no trade for a Joker take-back when the Joker would have nowhere to go', () => {
    const a = P.advise({ board: board({ A: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'joker', 7: 'card', 8: 'joker', 9: 'card', 10: 'card', J: 'card', Q: 'card' }),
      mine: ['K', 'JK', '6', '3'], theirs: ['Q', 'J', '5', '4'], myTurn: true, score: 11, theirScore: 19 });
    return a.play.card === 'JK' && a.play.slot === 1 && a.trades.length === 0;
  });
  // (2026-12-25) It was "on an open board a Joker is kept for a midpoint, not spent for 2" (A down, two Jokers, a 5 and a
  // 7): 200 games played out from there by the advice itself gave a Joker on Q and the 7 on 7 the same 66%, so that was a
  // rule of thumb, not a fact. What is certain: the slot's own card goes there, not the Joker held beside it.
  T('portau: a slot\'s own card takes the 7, not the Joker held beside it', () => {
    const a = P.advise({ board: board({ A: 'card', 7: 'card' }), mine: ['JK', '4', '10', 'K'], theirs: ['3', '9', 'A', '2'], myTurn: true });
    return a.play.card === '4' && a.play.points === 7;
  });

  // (2026-12-25) The play is chosen by games played out and a look-ahead together: the same table, the same advice.
  T('portau: the same table always gets the same advice, with the share of games won', () => {
    const s = { board: board({ 3: 'card', 9: 'card', J: 'joker' }), mine: ['6', 'JK', 'J', '3'], theirs: ['4', '5', 'Q', '?'], myTurn: true, score: 3, theirScore: 6 };
    const a = P.advise(s), b = P.advise(s);
    return JSON.stringify(a) === JSON.stringify(b) && a.win > 0 && a.win < 1;
  });

  T('portau: a time limit cuts the games short and still gives a play', () => {
    const s = { board: board({ 3: 'card' }), mine: ['6', 'JK', 'J', 'K'], theirs: ['4', '5', 'Q', '2'], myTurn: true, score: 0, theirScore: 0 };
    const c = P.choose(s, 1), full = P.choose(s, 0);
    return !!c.play && c.games >= 125 && full.games === 1000;
  });

  T('portau: no trades at 0 points (the game refuses them), and one trade per point', () => {
    const s = { board: board({ 7: 'card' }), mine: ['4', '7', '2', '3'], theirs: ['JK', 'K', '3', '8'], myTurn: true };
    const none = P.advise(Object.assign({ score: 0 }, s));
    const two = { board: board({ A: 'card', 2: 'card', 7: 'card' }), mine: ['A', '2', '7', '5'], theirs: ['K', 'K', 'Q', 'Q'], myTurn: true };
    const one = P.advise(Object.assign({ score: 1 }, two));
    const zero = P.advise(Object.assign({ score: 0 }, two));
    return !none.trades.length && !zero.trades.length
      && P.advise(two).trades.length === 3 && one.trades.length === 1 && /Only 1 trade/.test(one.notes[0]);
  });

  T('portau: a draw counts only slots the hand does not already fill (no trade for a card the hand has)', () => {
    // 7 and 10 are open; the 7 is played and a 10 stays in hand, so a new card could only be a second 10 or 7.
    const b = board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'card', 8: 'card', 9: 'card', J: 'card', Q: 'card', K: 'card' });
    const r = P.advise({ board: b, mine: ['6', '7', '10', '10'], theirs: ['3', '8', 'Q', '4'], myTurn: true, score: 10, theirScore: 10 });
    return r.play && r.play.card === '7' && !r.trades.some((t) => t.card === '6');
  });

  T('portau: a Joker kept (here one taken back) covers an open slot too, so dead cards are kept', () => {
    // A and 10 are open; the 8 takes back the Joker on 8, and the A and that Joker cover both slots.
    const b = board({ 2: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'card', 7: 'card', 8: 'joker', 9: 'card', J: 'card', Q: 'card', K: 'card' });
    const r = P.advise({ board: b, mine: ['A', '5', '3', '8'], theirs: ['5', '9', 'K', 'K'], myTurn: true, locked: ['8'], score: 22, theirScore: 20 });
    return r.play && r.play.card === '8' && r.play.capture && r.trades.length === 0;
  });

  T('portau: the advice says whether a play is offensive, blocking, defensive or setup, in a line after the play', () => {
    // Offensive: the 7 is the most this turn. Blocking: the same 7, which the other side's 6 would have taken.
    const o = P.advise({ board: board({ 3: 'card', 9: 'card' }), mine: ['6', '2', 'Q', 'K'], theirs: ['4', '5', 'J', 'A'], myTurn: true });
    const k = P.advise({ board: board({ 3: 'card', 9: 'card' }), mine: ['6', '2', 'Q', 'K'], theirs: ['6', '5', 'J', 'A'], myTurn: true });
    // Defensive: 6 on 6 (+4) would open 5 for 7, which the other side's Joker fills; J on J is +2 and opens nothing.
    const d = P.advise({ board: board({ 3: 'card', 4: 'card', 7: 'card', 10: 'card' }), mine: ['JK', '6', 'JK', 'J'], theirs: ['8', 'A', '3', 'JK'], myTurn: true });
    // Setup: A on A (+2) opens 2 for 7, and only this hand holds a 2.
    const s = P.advise({ board: board({ 3: 'card', 7: 'card', 9: 'card' }), mine: ['2', '6', '10', 'A'], theirs: ['7', 'Q', '8', '4'], myTurn: true });
    const at = (a) => a.lines.indexOf(a.style.line) === a.lines.findIndex((l) => /^(Then p|P)lay /.test(l)) + 1;
    return o.style.kind === 'offensive' && !o.marks.about.length && at(o)
      && k.style.kind === 'blocking' && /taken it with a 6/.test(k.style.line) && JSON.stringify(k.marks.about) === '[{"card":"6","slot":5}]' && at(k)
      && d.play.card === 'J' && d.style.kind === 'defensive' && /opens a 7/.test(d.style.line) && at(d)
      && s.play.card === 'A' && s.style.kind === 'setup' && /7 on 2 that only you/.test(s.style.line) && at(s);
  });

  T('portau: no trades once the lead is safe (the other side cannot catch up on the open slots)', () => {
    // House game 10 of 2026-12-11: Q on Q leaves only 8 (worth 7 at most); 28 - 16 is safe, 28 - 21 is not.
    const b = board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'joker', 7: 'card', 9: 'card', 10: 'card', J: 'card', K: 'card' });
    const s = { board: b, mine: ['Q', '3', '3', '2'], theirs: ['9', '9', '5', '6'], myTurn: true, score: 21 };
    // With no card to place: only the free trade-all, not paid trades (they spent a safe lead in simulated games).
    const none = P.advise({ board: b, mine: ['3', '3', '2', 'A'], theirs: ['9', '9', '5', '6'], myTurn: true, score: 28, theirScore: 10 });
    const safe = P.advise(Object.assign({ theirScore: 16 }, s)), close = P.advise(Object.assign({ theirScore: 21 }, s));
    return safe.play.card === 'Q' && safe.trades.length === 0 && /lead is safe/.test(safe.notes[0])
      && !close.notes.some((n) => /lead is safe/.test(n)) && none.trades.length === 0 && none.play === null && P.maxTake(board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 7: 'card', 8: 'card', 9: 'card', 10: 'card', J: 'card', Q: 'card', K: 'card' })) === 11;
  });

  T('portau: taking a Joker back is setup, or blocking when the other side holds the card that would take it', () => {
    const b = board({ A: 'joker', 3: 'card', 5: 'card', 7: 'card', 9: 'card', 10: 'card', K: 'card' });
    const set = P.advise({ board: b, mine: ['3', 'A', '10', 'A'], theirs: ['8', '6', '5', '9'], myTurn: true });
    const def = P.advise({ board: b, mine: ['3', 'A', '10', 'A'], theirs: ['8', 'A', '5', '9'], myTurn: true });
    return set.play.capture && set.style.kind === 'setup' && def.play.capture && def.style.kind === 'blocking' && def.marks.about[0].card === 'A';
  });

  // (2026-12-20, the coach review) With no card to place, no list of paid trades before the free 'Trade all & end turn'
  // (it advised three trades and then trading all). One trade at most, with the chance of a card to play.
  T('portau: no card to place: at most one paid trade, with its chance, else trade all & end turn; none at 0 points or with the lead safe', () => {
    const b = board({ 2: 'card', 5: 'card', 9: 'card', J: 'card' });
    const one = P.advise({ board: b, mine: ['J', '2', '5', '9'], theirs: ['4', '7', 'Q', 'A'], myTurn: true, score: 6, theirScore: 4 });
    const broke = P.advise({ board: b, mine: ['J', '2', '5', '9'], theirs: ['4', '7', 'Q', 'A'], myTurn: true, score: 0, theirScore: 4 });
    const full = board({ A: 'card', 2: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'card', 7: 'card', 8: 'card', 10: 'card', J: 'card', Q: 'card', K: 'card' });
    const won = P.advise({ board: full, mine: ['J', '10', '2', 'A'], theirs: ['4', '7', 'Q', 'A'], myTurn: true, score: 30, theirScore: 4 });
    return one.play === null && one.trades.length === 1 && one.lines.length === 1 && /Trade (J|2|5|9) \(-1 point\) for a \d+% chance/.test(one.lines[0]) && !/Trade first/.test(one.lines.join(' '))
      && broke.trades.length === 0 && broke.lines.join(' ') === 'No card can be placed: trade all & end turn.' && broke.notes.length === 0
      && won.trades.length === 0 && won.lines.join(' ') === 'No card can be placed: trade all & end turn.'
      && Math.abs(P.playChance(b, ['J', '2', '5', '9'], ['4', '7', 'Q', 'A']) - 0.82) < 0.01;
  });

  // (2026-12-25, the owner's game) An unread card is never called unplayable.
  T('portau: with a card unread, never "no card can be placed": what to look for instead', () => {
    const b = board({ A: 'card', 3: 'card', 4: 'card', 5: 'card', 6: 'card', 7: 'card', 8: 'card', 9: 'card', J: 'card', Q: 'card', K: 'card' });
    const two = P.advise({ board: b, mine: ['?', '?', '7', '5'], theirs: ['K', '6', '9', 'Q'], myTurn: true, score: 25, theirScore: 15 });
    const one = P.advise({ board: b, mine: ['?', 'J', '7', '5'], theirs: ['K', '6', '9', 'Q'], myTurn: true, score: 25, theirScore: 15 });
    const plays = P.advise({ board: b, mine: ['?', '2', '7', '5'], theirs: ['K', '6', '9', 'Q'], myTurn: true, score: 25, theirScore: 15 });
    return two.lines.join() === '2 of your cards were not read. If one is a Joker or 2, 10, play it; else trade all & end turn.' && !two.trades.length
      && one.lines.join() === 'One of your cards was not read. If it is a Joker or 2, 10, play it; else trade all & end turn.'
      && plays.play.card === '2' && /^1 of your cards could not be read/.test(plays.notes[0]);
  });

  // (2026-12-25, the owner's wish) The advice as marks for the cards drawn on the screen.
  T('portau: marks name the card to play and its slot, the cards to trade, the kind of play and the cards it is about; none when there is nothing to do', () => {
    const b = board({ 7: 'card', 10: 'card', J: 'card', K: 'card' });
    const a = P.advise({ board: b, mine: ['A', '2', '6', 'J'], theirs: ['4', 'A', '4', '8'], myTurn: true, score: 7, theirScore: 6 });
    const d = P.advise({ board: b, mine: ['A', '2', '6', '9'], theirs: ['4', 'A', '4', '8'], myTurn: true, locked: ['9'], score: 6, theirScore: 6, house: true });
    const dead = board({ 2: 'card', 5: 'card', 9: 'card', J: 'card' });
    const pass = P.advise({ board: dead, mine: ['J', '2', '5', '9'], theirs: ['4', '7', 'Q', 'A'], myTurn: true, score: 0, theirScore: 4 });
    const unread = P.advise({ board: dead, mine: ['J', '2', '5', '?'], theirs: ['4', '7', 'Q', 'A'], myTurn: true, score: 0, theirScore: 4 });
    const wait = P.advise({ board: b, mine: ['A'], theirs: ['4'], myTurn: false });
    return a.marks.play.card === a.play.card && a.marks.play.slot === a.play.slot && a.marks.trade.indexOf('J') >= 0 && a.marks.type === a.style.kind && a.marks.turnin === false
      && d.marks.type === 'defensive' && JSON.stringify(d.marks.about) === '[{"card":"8","slot":7}]'
      && pass.marks.turnin && pass.marks.play === null && !pass.marks.trade.length && unread.marks === null && wait.marks === null;
  });

  // (2026-12-25) From the check of the coach on 33 turns against the House, each judged by far deeper play from there: the
  // choices it had wrong, or that were clear. The first took a Joker back (won 1 game in 5) and kept three dead cards.
  T('portau: turns the coach was checked on: dead cards go before a weak play, and the clear plays are found', () => {
    const c = 'card', j = 'joker';
    const late = P.advise({ board: board({ A: c, 4: c, 5: c, 6: c, 7: c, 8: c, 9: j, 10: j, J: c, Q: c, K: c }), mine: ['Q', 'K', '10', 'A'], theirs: ['7', '9', 'K', '8'], myTurn: true, score: 19, theirScore: 20, house: true });
    const mid = P.advise({ board: board({ A: c, 3: c, 4: c, 5: c, 7: c, 9: c }), mine: ['5', '5', 'J', 'A'], theirs: ['K', 'A', 'Q', '8'], myTurn: true, score: 9, theirScore: 10, house: true });
    const open = P.advise({ board: board({ 7: c }), mine: ['7', '8', 'K', 'J'], theirs: ['Q', 'J', 'Q', '7'], myTurn: true, score: 0, theirScore: 0, house: true });
    const end = P.advise({ board: board({ A: c, 2: c, 3: c, 4: c, 5: c, 6: c, 7: c, 8: c, 9: c, 10: j, J: c, Q: c }), mine: ['10', '10', 'J', 'JK'], theirs: ['8', '8', '9', 'K'], myTurn: true, score: 18, theirScore: 17, house: true });
    return /^Trade first: A/.test(late.lines[0]) && mid.trades.map((t) => t.card).sort().join() === '5,5,A'
      && open.play.card === 'J' && end.play.card === 'JK' && end.play.slot === 12;
  });

})(window.PantheonTest);
