// Pantheon engine: advice for Portau, the card game in the Fornax casino. Given the board, both hands (they are face
// up), and whose turn it is, it says which cards to trade first and which card to put where, and why.
//
// The rules, as seen in play: 13 slots A, 2..10, J, Q, K, one card already on the board at the start. A card goes on
// its own empty slot; a Joker on any empty slot, and a real card on its slot takes a Joker there back into its hand
// (scoring nothing). A placed card scores by the nearest filled slots (a Joker counts) on each side: one side only 2,
// both sides with unequal gaps 4, equal gaps (a midpoint) 7. Before placing, any card may be traded for a new one at
// -1 each, except a card drawn earlier in the same turn. The game ends when all 13 slots are filled.
//
// The advice: trade the dead cards (their slot holds a real card) while a draw is worth more than the point it costs;
// then the play that wins most over the next few turns against the other side's known hand (a short look-ahead), with
// what it opens: a midpoint the other side holds the card or a Joker for is a 7 handed over. (s59) The other side also
// draws: a card after each play, and one for each dead card it trades. The look-ahead weighs what those draws could
// give it, so a 7 only you can fill now is not held back for later when a draw could take it first (the owner's game
// of 2026-12-11: holding the J for later while the other side drew towards it). Pure functions; the helper
// (Pantheon.Live.psm1) feeds it what it reads off the screen and shows the lines over the game.
'use strict';

(function (global) {
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const JOKER = 'JK';
  const NAMES = { A: 'A', J: 'J', Q: 'Q', K: 'K', JK: 'Joker' };
  const JOKER_WORTH = 4.5;   // a Joker in hand: any open midpoint later (s59: 2.5 spent Jokers on +2 in the opening)
  const DEPTH = 4, FADE = 0.85;
  const OPPONENT = 'Your opponent', THEM = 'your opponent';

  function name(card) { return NAMES[card] || card; }
  function slotOf(card) { return RANKS.indexOf(card); }
  function filled(board, i) { return board[i] === 'card' || board[i] === 'joker'; }
  function full(board) { for (let i = 0; i < 13; i++) if (!filled(board, i)) return false; return true; }

  // The nearest filled slots either side of slot, -1 when none.
  function neighbours(board, slot) {
    let l = -1, r = -1;
    for (let i = slot - 1; i >= 0; i--) if (filled(board, i)) { l = i; break; }
    for (let i = slot + 1; i < 13; i++) if (filled(board, i)) { r = i; break; }
    return { l, r };
  }

  // What a card on this empty slot scores: 2, 4 or 7 (0 on an empty board, which the game never has).
  function points(board, slot) {
    if (filled(board, slot)) return null;
    const { l, r } = neighbours(board, slot);
    if (l < 0 && r < 0) return 0;
    if (l < 0 || r < 0) return 2;
    return slot - l === r - slot ? 7 : 4;
  }

  // The plays a hand has: { card, slot, points, capture }.
  function plays(board, hand) {
    const out = [], seen = {};
    for (const card of hand) {
      if (seen[card]) continue;
      seen[card] = true;
      if (card === JOKER) {
        for (let s = 0; s < 13; s++) if (!filled(board, s)) out.push({ card, slot: s, points: points(board, s), capture: false });
      } else {
        const s = slotOf(card);
        if (s < 0) continue;
        if (board[s] === 'joker') out.push({ card, slot: s, points: 0, capture: true });
        else if (!filled(board, s)) out.push({ card, slot: s, points: points(board, s), capture: false });
      }
    }
    return out;
  }

  function apply(board, hand, play) {
    const b = board.slice(), h = hand.slice();
    b[play.slot] = play.card === JOKER ? 'joker' : 'card';
    h.splice(h.indexOf(play.card), 1);
    if (play.capture) h.push(JOKER);
    return { board: b, hand: h };
  }

  function jokers(hand) { let n = 0; for (const c of hand) if (c === JOKER) n++; return n; }

  // (2026-12-25, for 0.1.93) The search below works on plain numbers instead of boards and hands: a card is 0-12 for A..K
  // and 13 for a Joker, a hand the count of each, a board two sets of bits (the filled slots, and those a Joker holds).
  const ALL = 8191, HAND = 4;
  let table = null;          // points by board (the filled slots' bits) and slot, worked out once
  function makeTable() {
    table = new Uint8Array(8192 * 13);
    for (let m = 0; m < 8192; m++) {
      for (let s = 0; s < 13; s++) {
        if (m >> s & 1) continue;
        let l = -1, r = -1;
        for (let i = s - 1; i >= 0; i--) if (m >> i & 1) { l = i; break; }
        for (let i = s + 1; i < 13; i++) if (m >> i & 1) { r = i; break; }
        table[m * 13 + s] = l < 0 && r < 0 ? 0 : l < 0 || r < 0 ? 2 : s - l === r - s ? 7 : 4;
      }
    }
  }
  function idOf(card) { return card === JOKER ? 13 : slotOf(card); }
  function size(h) { let n = 0; for (let i = 0; i < 14; i++) n += h[i]; return n; }

  // Points to me minus points to them over the next plies, both sides playing their best from known hands. My own
  // draws are unknown and left out; the other side's are weighed (draws: how many unknown cards it holds by then, and
  // whether getting one costs it a trade). A side with no play passes.
  function search(board, mine, theirs, depth, myTurn, draw) {
    if (!table) makeTable();
    const me = new Int8Array(14), them = new Int8Array(14);
    let m = 0, j = 0;
    for (let i = 0; i < 13; i++) if (filled(board, i)) { m |= 1 << i; if (board[i] === 'joker') j |= 1 << i; }
    for (const c of mine) { const id = idOf(c); if (id >= 0) me[id]++; }
    for (const c of theirs) { const id = idOf(c); if (id >= 0) them[id]++; }
    return look(m, j, me, them, depth, myTurn, draw);
  }

  // The search itself, on the bits and counts above (m: filled slots, j: those a Joker holds).
  // (2026-12-25) It makes no new objects: a copy of the board and hand for every step came to as much as 145 MB on an
  // open table, more than the helper lets the engine use, and Windows' engine can end the whole program when it runs out.
  // The hands are changed for a step and put back after it.
  const FREE = { cost: 0 };                                          // a draw that costs no trade
  const DRAWS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 10, 11, 12, 13];      // the order the drawn cards are weighed in
  const outV = new Float64Array(14 * (DEPTH + 1)), outN = new Int8Array(14 * (DEPTH + 1));   // each depth its own part
  function look(m, j, me, them, depth, myTurn, draw) {
    if (m === ALL) return 0;   // the game is over: a Joker left in hand is worth nothing
    if (depth === 0) return JOKER_WORTH * (me[13] - them[13]);
    const hand = myTurn ? me : them, after = myTurn ? draw : FREE;
    let best = myTurn ? -Infinity : Infinity, any = false;
    for (let c = 0; c < 13; c++) {
      if (!hand[c]) continue;
      const bit = 1 << c;
      let v;
      if (j & bit) {
        hand[c]--; hand[13]++;
        v = FADE * look(m, j & ~bit, me, them, depth - 1, !myTurn, after);
        hand[c]++; hand[13]--;
      } else if (!(m & bit)) {
        const p = table[m * 13 + c];
        hand[c]--;
        v = (myTurn ? p : -p) + FADE * look(m | bit, j, me, them, depth - 1, !myTurn, after);
        hand[c]++;
      } else continue;
      any = true;
      if (myTurn ? v > best : v < best) best = v;
    }
    if (hand[13]) {
      hand[13]--;
      for (let s = 0; s < 13; s++) {
        const bit = 1 << s;
        if (m & bit) continue;
        const p = table[m * 13 + s];
        const v = (myTurn ? p : -p) + FADE * look(m | bit, j | bit, me, them, depth - 1, !myTurn, after);
        any = true;
        if (myTurn ? v > best : v < best) best = v;
      }
      hand[13]++;
    }
    if (!any) best = FADE * look(m, j, me, them, depth - 1, !myTurn, after);
    if (myTurn || !draw) return best;
    // The other side's draw: for each card it could get, its best play with that card if that beats its known best.
    let total = 0, outs = 0, top = 0;
    for (let c = 0; c < 14; c++) total += unseenOf(c, m, j, me, them);
    if (!total) return best;
    for (let s = 0; s < 13; s++) if (!(m >> s & 1) && table[m * 13 + s] > top) top = table[m * 13 + s];
    const at = depth * 14, room = size(them) < HAND;
    for (let i = 0; i < 14; i++) {
      const c = DRAWS[i], n = unseenOf(c, m, j, me, them);
      if (!n) continue;
      let v = best;
      if (c === 13) {
        // A drawn Joker's best places: the first three empty slots worth most now. The hand is as before the draw.
        for (let s = 0, k = 0; s < 13 && k < 3; s++) {
          if (m >> s & 1 || table[m * 13 + s] !== top) continue;
          k++;
          const w = draw.cost - top + FADE * look(m | 1 << s, j | 1 << s, me, them, depth - 1, true, FREE);
          if (w < v) v = w;
        }
      } else if (j >> c & 1) {
        if (room) them[13]++;   // the Joker taken back, when the hand has room for it
        const w = draw.cost + FADE * look(m, j & ~(1 << c), me, them, depth - 1, true, FREE);
        if (room) them[13]--;
        if (w < v) v = w;
      } else if (!(m >> c & 1)) {
        const w = draw.cost - table[m * 13 + c] + FADE * look(m | 1 << c, j, me, them, depth - 1, true, FREE);
        if (w < v) v = w;
      }
      let q = at + outs++;   // kept in order, the best for the other side first
      while (q > at && outV[q - 1] > v) { outV[q] = outV[q - 1]; outN[q] = outN[q - 1]; q--; }
      outV[q] = v; outN[q] = n;
    }
    // With several dead cards to trade it draws until one helps: the best of k draws (without replacement).
    const k = Math.max(1, Math.min(draw.n || 1, total));
    let seen = 0, before = 0, sum = 0;
    for (let i = at; i < at + outs; i++) {
      seen += outN[i];
      let miss = 1;
      for (let d = 0; d < k; d++) miss *= Math.max(0, total - seen - d) / (total - d);
      sum += outV[i] * (1 - miss - before);
      before = 1 - miss;
    }
    return sum;
  }
  // How many of one card neither hand nor the board shows.
  function unseenOf(c, m, j, me, them) {
    let n = 4 - me[c] - them[c];
    if (c < 13) { if (m >> c & 1 && !(j >> c & 1)) n--; } else for (let b = j; b; b &= b - 1) n--;
    return n > 0 ? n : 0;
  }

  // How many of each card are still unseen (4 of each rank, 4 Jokers, less the board and both hands).
  function unseen(board, mine, theirs) {
    const left = {};
    for (const r of RANKS) left[r] = 4;
    left[JOKER] = 4;
    for (let i = 0; i < 13; i++) { if (board[i] === 'card') left[RANKS[i]]--; else if (board[i] === 'joker') left[JOKER]--; }
    for (const c of mine.concat(theirs)) if (left[c] !== undefined) left[c]--;
    let total = 0;
    for (const k in left) { if (left[k] < 0) left[k] = 0; total += left[k]; }
    return { left, total };
  }

  // What a new card is worth on this board, on average: each unseen card's best score now.
  // keep: the cards still in hand after this turn's play. A slot one of them already fills adds nothing to a draw
  // (game 12 of 2026-12-11: with two Qs in hand a drawn Q was counted as worth 7, and a dead J traded for it).
  function drawWorth(board, mine, theirs, keep) {
    const { left, total } = unseen(board, mine, theirs);
    if (!total) return 0;
    // A Joker kept covers the best open slot the real cards don't (game 13: holding A and a Joker with A and 10
    // open, two dead cards were to be traded for draws that could add nothing).
    const cover = new Set((keep || []).filter((c) => c !== JOKER).map(slotOf));
    for (let j = jokers(keep || []); j > 0; j--) {
      let top = -1, tp = -1;
      for (let s = 0; s < 13; s++) { const p = points(board, s); if (p !== null && !filled(board, s) && !cover.has(s) && p > tp) { tp = p; top = s; } }
      if (top >= 0) cover.add(top);
    }
    const covered = (s) => cover.has(s);
    let best = 0;
    for (let s = 0; s < 13; s++) { const p = points(board, s); if (p !== null && p > best && !covered(s)) best = p; }
    let sum = 0;
    for (const r of RANKS) {
      const s = slotOf(r);
      if (covered(s)) continue;
      // A Joker taken back is worth no more than the best open slot it could still go on (a House game of 2026-12-11:
      // with only K open and a K in hand, a 3 was to be traded for a draw that could take back a Joker with nowhere to go).
      if (board[s] === 'joker') sum += left[r] * Math.min(JOKER_WORTH, best);
      else if (!filled(board, s)) sum += left[r] * points(board, s);
    }
    sum += left[JOKER] * best;
    return sum / total;
  }

  // (2026-12-20) The chance that one new card can be placed on this board (a Joker anywhere open; a card on its own empty
  // slot, or on its slot's Joker to take it back), from the cards not yet seen.
  function playChance(board, mine, theirs) {
    const { left, total } = unseen(board, mine, theirs);
    if (!total) return 0;
    let open = false;
    for (let s = 0; s < 13; s++) if (!filled(board, s)) open = true;
    let n = open ? left[JOKER] : 0;
    for (const r of RANKS) { const s = slotOf(r); if (!filled(board, s) || board[s] === 'joker') n += left[r]; }
    return n / total;
  }

  function why(board, slot) {
    const { l, r } = neighbours(board, slot);
    if (l < 0 || r < 0) return slot === 0 || slot === 12 ? 'an end slot' : 'one side only';
    if (slot - l === r - slot) return 'midway between ' + RANKS[l] + ' and ' + RANKS[r];
    return 'between ' + RANKS[l] + ' and ' + RANKS[r];
  }

  // Midpoints (7s) that a play opens: empty slots worth 7 after it that were not before.
  function opens(board, play) {
    const after = play.card === JOKER ? 'joker' : 'card';
    const b = board.slice();
    b[play.slot] = after;
    const out = [];
    for (let s = 0; s < 13; s++) if (!filled(b, s) && points(b, s) === 7 && points(board, s) !== 7) out.push(s);
    return out;
  }

  function canFill(hand, slot, board) {
    if (hand.indexOf(JOKER) >= 0 && !filled(board, slot)) return true;
    return hand.indexOf(RANKS[slot]) >= 0 && (!filled(board, slot) || board[slot] === 'joker');
  }

  function count(hand, card) { let n = 0; for (const c of hand) if (c === card) n++; return n; }

  // The most one side could still score on the open slots: every order the slots could fill in, each filled by that
  // side (for its points) or the other (for none). A Joker taken back scores nothing and fills nothing new, so this
  // bounds everything still to come.
  function maxTake(board) {
    const memo = new Map();
    const go = (b, mask) => {
      if (memo.has(mask)) return memo.get(mask);
      let best = 0;
      for (let s = 0; s < 13; s++) {
        if (filled(b, s)) continue;
        const p = points(b, s);
        b[s] = 'card';
        const rest = go(b, mask | (1 << s));
        b[s] = null;
        if (p + rest > best) best = p + rest;
      }
      memo.set(mask, best);
      return best;
    };
    let m = 0;
    for (let s = 0; s < 13; s++) if (filled(board, s)) m |= 1 << s;
    return go(board.map((x) => (x ? 'card' : null)), m);
  }

  // What kind of play the advice is, from the board (the owner's wish of 2026-12-11: say whether a play is for
  // points now, to keep the other side's points down, or to set up a bigger play later). { kind, line }, kind one of
  // 'offensive' (the most points this turn), 'defensive' (fewer points now, but it takes or keeps the other side off
  // a slot it could score on), 'setup' (fewer points now, for a better play later).
  function style(board, mine, theirs, play) {
    const list = plays(board, mine).filter((p) => !p.capture);
    const top = list.reduce((m, p) => Math.max(m, p.points), 0);
    const theyCan = (s) => canFill(theirs, s, board) && points(board, s) >= 4;
    if (play.capture) {
      // Their card of that rank would take the Joker back first; otherwise the Joker is kept for a bigger play.
      if (theirs.indexOf(RANKS[play.slot]) >= 0) return { kind: 'defensive', line: 'Defensive: it takes the Joker back before ' + THEM + ' can.' };
      return { kind: 'setup', line: 'Setup: 0 now, but the Joker can take a bigger slot later.' };
    }
    // A Joker on a slot whose card the other side holds does not keep it off: that card takes the Joker back.
    const blocks = theyCan(play.slot) && !(play.card === JOKER && theirs.indexOf(RANKS[play.slot]) >= 0);
    if (play.points >= top) {
      return { kind: 'offensive', line: 'Offensive: the most points this turn' + (blocks ? ', and it keeps ' + THEM + ' off that slot.' : '.') };
    }
    if (blocks) return { kind: 'defensive', line: 'Defensive: ' + THEM + ' could score ' + points(board, play.slot) + ' on ' + RANKS[play.slot] + ' next turn; this takes it first.' };
    // A bigger play now with a real card that would open a 7 the other side can fill. (A bigger Joker play passed up is
    // the Joker kept, below.)
    const after = apply(board, mine, play);
    const risky = list.filter((p) => p.card !== JOKER && p.points > play.points && opens(board, p).some((s) => canFill(theirs, s, apply(board, mine, p).board)));
    if (risky.length) return { kind: 'defensive', line: 'Defensive: ' + name(risky[0].card) + ' on ' + RANKS[risky[0].slot] + ' scores more but opens a 7 for ' + THEM + '.' };
    const sets = opens(board, play).filter((s) => !canFill(theirs, s, after.board) && canFill(after.hand, s, after.board));
    if (sets.length) return { kind: 'setup', line: 'Setup: it opens a 7 on ' + RANKS[sets[0]] + ' that only you can fill.' };
    if (play.card !== JOKER && jokers(mine)) return { kind: 'setup', line: 'Setup: the Joker is kept for a bigger slot later.' };
    const kept = list.filter((p) => p.points > play.points && !canFill(theirs, p.slot, board)).map((p) => name(p.card));
    return { kind: 'setup', line: 'Setup: ' + (kept.length ? kept.filter((v, i, a) => a.indexOf(v) === i).join(', ') + ' can wait (only you can fill ' + (kept.length > 1 ? 'those' : 'it') + '); this is ' : 'this is ') + 'the better play over the next turns.' };
  }

  // The advice for one moment of a game. state: { board: 13 x null|'card'|'joker', mine: [...], theirs: [...],
  // myTurn, locked: [cards drawn earlier this turn, which cannot be traded], score, theirScore: points when known }.
  // A trade costs a point and the game refuses one at 0 points, so a known score caps the trades. Unknown cards ('?')
  // are left out of the look-ahead and named in a note.
  function advise(state) {
    const board = (state.board || []).slice(0, 13);
    while (board.length < 13) board.push(null);
    const all = (state.mine || []).slice(), unknown = all.filter((c) => c !== JOKER && slotOf(c) < 0).length;
    const mine = all.filter((c) => c === JOKER || slotOf(c) >= 0);
    const theirs = (state.theirs || []).filter((c) => c === JOKER || slotOf(c) >= 0);
    const locked = (state.locked || []).slice();
    const out = { trades: [], play: null, warnings: [], notes: [], lines: [] };
    if (full(board)) { out.lines.push('The board is full: the game is over.'); return out; }
    if (state.myTurn === false) {
      const threats = plays(board, theirs).filter((p) => p.points === 7);
      out.lines.push(OPPONENT + ' to play.');
      if (threats.length) out.lines.push('It can take 7 on ' + threats.map((p) => RANKS[p.slot]).filter((v, i, a) => a.indexOf(v) === i).join(', ') + '.');
      return out;
    }

    // The play: best over the look-ahead; a tie goes to the higher score now, then to a real card over a Joker. The
    // other side can trade a dead card for a draw on its next turn (at a point), or holds an unread card.
    const theirDead = theirs.some((c) => c !== JOKER && board[slotOf(c)] === 'card');
    const theirUnknown = (state.theirs || []).length > theirs.length;
    const theirBroke = typeof state.theirScore === 'number' && state.theirScore < 1;
    const deadCount = theirs.filter((c) => c !== JOKER && board[slotOf(c)] === 'card').length;
    const spend = typeof state.theirScore === 'number' ? Math.floor(state.theirScore) : deadCount;
    const theirDraw = theirUnknown ? { cost: 0, n: 1 } : theirDead && !theirBroke ? { cost: 1, n: Math.max(1, Math.min(deadCount, spend)) } : null;
    let best = null;
    for (const p of plays(board, mine)) {
      const next = apply(board, mine, p);
      const v = p.points + FADE * search(next.board, next.hand, theirs, DEPTH - 1, false, theirDraw);
      const key = v * 1000 + p.points * 10 + (p.card === JOKER ? 0 : 1);
      if (!best || key > best.key) best = Object.assign({ value: v, key }, p);
    }

    // Trades: dead cards (their slot holds a real card), and a second copy of the card about to be played, while a
    // new card is worth more than the point it costs. A card drawn earlier this turn cannot be traded.
    const after = best ? apply(board, mine, best) : { board, hand: mine };
    // A play that fills the board ends the game: a new card is worth nothing then (a Tenno game of 2026-12-11: three
    // dead cards traded before the last card went down).
    // A won game: the other side cannot catch up even taking every open slot at its best. A bet pays on the win, so a
    // trade then only spends a point (House games 10-11 of 2026-12-11, where the trades advised were skipped by hand).
    // With no card to place it holds too: the free 'Trade all & end turn' keeps the lead (paid trades spent a safe
    // lead in simulated games).
    const safe = typeof state.score === 'number' && typeof state.theirScore === 'number'
      && state.score + (best ? best.points : 0) - state.theirScore > maxTake(after.board);
    const worth = full(after.board) || safe ? 0 : drawWorth(after.board, mine, theirs, after.hand);
    const usable = locked.slice();
    const dead = [];
    for (const c of mine) {
      if (c === JOKER) continue;
      const s = slotOf(c);
      if (board[s] === 'card') dead.push({ card: c, why: RANKS[s] + ' is filled' });
    }
    if (best && best.card !== JOKER && count(mine, best.card) > 1) {
      for (let i = 1; i < count(mine, best.card); i++) dead.push({ card: best.card, why: 'a second ' + name(best.card) });
    }
    const budget = typeof state.score === 'number' ? Math.max(0, Math.floor(state.score)) : Infinity;
    let broke = false;
    for (const d of dead) {
      const li = usable.indexOf(d.card);
      if (li >= 0) { usable.splice(li, 1); out.notes.push(name(d.card) + ' was just drawn: it can\'t be traded this turn.'); continue; }
      // 1, not 0.75: in 10,000 simulated games per setting (self-play against a model of the House) it scored higher.
      if (worth >= 1) { if (out.trades.length < budget) out.trades.push(d); else broke = true; }
    }
    if (broke) out.notes.unshift(budget ? 'Only ' + budget + ' trade' + (budget > 1 ? 's' : '') + ': each costs a point.' : 'No trades at 0 points: the game refuses them.');
    if (safe && dead.length) out.notes.unshift('Your lead is safe whatever comes: no trades needed.');
    else if (dead.length && !out.trades.length && worth < 0.75 && !locked.length) out.notes.push('Keep the dead cards: a new card is worth less than the point a trade costs now.');

    // (2026-12-20, the coach review) No card to place: 'Trade all & end turn' is free, so no list of paid trades before it
    // (it advised "Trade first: J, 10, 2" then "trade all & end turn", three points for nothing). A paid trade only when a
    // new card could be placed this turn and is worth more than the point: one card at a time, with the chance.
    if (!best) {
      out.trades = [];
      out.notes = out.notes.filter((n) => /just drawn/.test(n));   // the notes on paid trades are about the list not given
      const t = dead.find((d) => locked.indexOf(d.card) < 0);
      const hit = t && budget >= 1 ? playChance(board, mine, theirs) : 0;
      if (t && hit > 0 && worth > 1) {
        out.trades.push(t);
        out.lines.push('No card can be placed. Trade ' + name(t.card) + ' (-1 point) for a ' + Math.round(100 * hit) + '% chance of one to play; else trade all & end turn.');
      } else out.lines.push('No card can be placed: trade all & end turn.');
      return out;
    }
    if (out.trades.length) out.lines.push('Trade first: ' + out.trades.map((t) => name(t.card) + ' (' + t.why + ')').join(', ') + '.');
    out.play = { card: best.card, slot: best.slot, points: best.points, capture: best.capture, value: Math.round(best.value * 10) / 10 };
    let line = (out.trades.length ? 'Then play ' : 'Play ') + name(best.card) + ' on ' + RANKS[best.slot] + ': ';
    if (best.capture) line += 'takes back the Joker there (0 now, a Joker for later).';
    else line += '+' + best.points + ' (' + why(board, best.slot) + ').';
    out.lines.push(line);
    out.style = style(board, mine, theirs, best);
    out.lines.push(out.style.line);
    if (!best.capture) {
      const opened = opens(board, best);
      const after = apply(board, mine, best);
      for (const s of opened) {
        if (canFill(theirs, s, after.board)) out.warnings.push('It opens ' + RANKS[s] + ' for 7, and ' + THEM + ' can fill it.');
        else if (canFill(after.hand, s, after.board)) out.notes.push('It sets up ' + RANKS[s] + ' for 7 that only you can fill.');
      }
      if (best.card === JOKER && theirs.indexOf(RANKS[best.slot]) >= 0) out.warnings.push(OPPONENT + ' holds a ' + RANKS[best.slot] + ' and can take this Joker back.');
    }
    // A slot only you can fill can wait; a 7 both can fill should go first (the look-ahead already plays it so).
    const holds = plays(board, mine).filter((p) => p.card !== JOKER && !p.capture && p.slot !== best.slot && !canFill(theirs, p.slot, board));
    if (holds.length && !out.warnings.length) {
      const { left, total } = unseen(board, mine, theirs);
      const odds = holds.map((p) => total ? (left[RANKS[p.slot]] + left[JOKER]) / total : 0);
      const risk = Math.round(100 * Math.max.apply(null, odds));
      out.notes.push('Only you can fill ' + holds.map((p) => RANKS[p.slot]).filter((v, i, a) => a.indexOf(v) === i).join(', ') + ' now' + (risk ? ' (a ' + risk + '% chance each draw gives your opponent one).' : '.'));
    }
    if (unknown) out.notes.push(unknown + ' of your cards could not be read.');
    for (const w of out.warnings) out.lines.push(w);
    return out;
  }

  // The card a log id stands for: 1-52 four suits of A..K, 53-56 Jokers.
  function cardOfId(id) {
    const n = Number(id);
    if (!(n >= 1 && n <= 56)) return null;
    return n > 52 ? JOKER : RANKS[(n - 1) % 13];
  }

  const api = { RANKS, JOKER, points, plays, apply, search, unseen, drawWorth, playChance, opens, advise, cardOfId, slotOf, maxTake };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPortau = api;
})(typeof window !== 'undefined' ? window : globalThis);
