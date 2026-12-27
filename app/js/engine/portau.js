// Pantheon engine: advice for Portau, the card game in the Fornax casino. Given the board, both hands (they are face
// up), and whose turn it is, it says which cards to trade first and which card to put where, and why.
//
// The rules, as seen in play: 13 slots A, 2..10, J, Q, K, one card already on the board at the start. A card goes on
// its own empty slot; a Joker on any empty slot, and a real card on its slot takes a Joker there back into its hand
// (scoring nothing). A placed card scores by the nearest filled slots (a Joker counts) on each side: one side only 2,
// both sides with unequal gaps 4, equal gaps (a midpoint) 7. Before placing, any card may be traded for a new one at
// -1 each, except a card drawn earlier in the same turn. The game ends when all 13 slots are filled.
//
// The advice (2026-12-25): each play, and each trade before it, is tried in many made-up endings of the game at hand, and
// the one that wins the most is advised (a bet pays on the win, not on the points); see "Games played out" below. Until
// then it was a look-ahead of four turns at the points alone. The reasons given with it (what it scores, what it opens,
// the kind of play) are read off the board. tools/portau-sim.js measures one version against another. Pure functions; the helper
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

  // The search itself, on the bits and counts of "Games played out" below (m: filled slots, j: those a Joker holds).
  // (2026-12-25) It makes no new objects: a copy of the board and hand for every step came to as much as 175 MB on an
  // open table, more than the helper lets the engine use, and Windows' engine ends the whole program when it runs out.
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

  // ---- Games played out (2026-12-25) ----
  // Each choice (every play, one trade of each card that may go, or trading all) is tried in up to GAMES made-up
  // endings of this very game: the unseen cards dealt at random, this side then playing a quick sensible game (move()
  // below) and the other side as the House was seen to (theirMove(); a person in half of the games, move() in the rest). The choice kept is the one that wins the most, its average lead breaking near ties. Half the choices are
  // dropped after each round, so the time goes to the close ones. All choices meet the same deals and the numbers come
  // from a fixed seed, so the same table always gets the same advice. The rules that are not certain (a hand is filled
  // up to four after a play; traded cards are not dealt again; the other side plays no better than that) are in play().
  // Cards here are 0-12 for A..K and 13 for a Joker; a board is two sets of bits: the filled slots, and those a Joker holds.
  const GAMES = 1000, MARGIN = 0.02, AHEAD = 0.1, ALL = 8191, HAND = 4, SWAPS = 35;
  let table = null;          // points by board and slot, worked out once
  const hands = [new Int8Array(14), new Int8Array(14)], deck = new Int8Array(14), fresh = new Int8Array(14);
  const lead = [0, 0];
  let left = 0, on = 0, jk = 0, seed = 1, plain = true;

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
  function random(n) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % n; }
  function idOf(card) { return card === JOKER ? 13 : slotOf(card); }
  function size(h) { let n = 0; for (let i = 0; i < 14; i++) n += h[i]; return n; }
  function drawFor(w) {
    if (left <= 0) return -1;
    let k = random(left);
    for (let c = 0; c < 14; c++) { k -= deck[c]; if (k < 0) { deck[c]--; left--; hands[w][c]++; return c; } }
    return -1;
  }
  function fillUp(w) { while (size(hands[w]) < HAND && drawFor(w) >= 0); }
  // The most a hand can score at once on this board.
  function topReply(m, h) {
    let b = 0;
    for (let s = 0; s < 13; s++) if ((h[13] || h[s]) && !(m >> s & 1) && table[m * 13 + s] > b) b = table[m * 13 + s];
    return b;
  }
  // The quick player: the points now, less most of the other side's best answer; a Joker is worth keeping until the last
  // slots, and is not left where the other side can take it. card * 16 + slot, or -1 with nothing to place.
  function move(h, o) {
    let best = -1, bv = -1e9, top = 0, open = 0;
    for (let c = 0; c < 13; c++) {
      const free = !(on >> c & 1);
      if (free) { open++; if (table[on * 13 + c] > top) top = table[on * 13 + c]; }
      if (!h[c]) continue;
      let v;
      if (jk >> c & 1) v = 2 - 0.7 * topReply(on, o);
      else if (free) { const m = on | 1 << c; v = table[on * 13 + c] - (m === ALL ? 0 : 0.7 * topReply(m, o)); }
      else continue;
      if (v > bv) { bv = v; best = c * 16 + c; }
    }
    if (h[13]) {
      for (let s = 0; s < 13; s++) {
        if (on >> s & 1 || table[on * 13 + s] < top) continue;
        const m = on | 1 << s;
        const v = top - (open <= 2 ? 0 : 3) - (o[s] ? 1.5 : 0) - (m === ALL ? 0 : 0.7 * topReply(m, o));
        if (v > bv) { bv = v; best = 13 * 16 + s; }
      }
    }
    return best;
  }
  function put(w, mv) {
    const c = mv >> 4, s = mv & 15;
    hands[w][c]--;
    if (c < 13 && jk >> s & 1) { jk &= ~(1 << s); hands[w][13]++; return; }
    lead[w] += table[on * 13 + s];
    on |= 1 << s;
    if (c === 13) jk |= 1 << s;
  }
  // The quick player's trades: dead cards, while a new one is worth 0.7 of a point (0.7 won more than 1 or 1.4).
  function tradeDead(w) {
    const h = hands[w];
    for (let g = 0; g < HAND && lead[w] > 0; g++) {
      let d = -1, sum = 0, top = 0;
      for (let c = 0; c < 13; c++) {
        if (on >> c & 1) { if (d < 0 && h[c] > fresh[c] && !(jk >> c & 1)) d = c; continue; }
        if (h[c]) continue;
        const p = table[on * 13 + c];
        sum += p; if (p > top) top = p;
      }
      if (d < 0 || (sum + top) / 14 < 0.7) return;
      h[d]--; lead[w]--;
      const x = drawFor(w);
      if (x >= 0) fresh[x]++;
    }
  }
  // The other side in the games, as the House played its 32 turns on 2026-12-25 (people play much alike): always the most points
  // it can score now. When that is 2 or less it trades a dead card about one time in three, and with nothing to place it
  // trades until something fits. card * 16 + slot, or -1.
  function theirMove(w) {
    const h = hands[w];
    for (;;) {
      let best = -1, bp = -1, dead = 0;
      for (let c = 0; c < 13; c++) {
        if (!h[c]) continue;
        const p = !(on >> c & 1) ? table[on * 13 + c] : jk >> c & 1 ? 0 : -1;
        if (p < 0) dead += h[c] - fresh[c];
        else if (p > bp) { bp = p; best = c * 16 + c; }
      }
      if (h[13]) {
        for (let s = 0; s < 13; s++) if (!(on >> s & 1) && table[on * 13 + s] > bp) { bp = table[on * 13 + s]; best = 13 * 16 + s; }
      }
      if (bp > 2 || dead <= 0 || lead[w] <= 0 || (bp >= 0 && random(100) >= SWAPS)) return best;
      let k = random(dead);
      for (let c = 0; c < 13; c++) {
        if (!h[c] || !(on >> c & 1) || jk >> c & 1) continue;
        k -= h[c] - fresh[c];
        if (k < 0) { h[c]--; lead[w]--; break; }
      }
      const x = drawFor(w);
      if (x >= 0) fresh[x]++;
    }
  }
  function playOut(w) {
    for (let g = 0; on !== ALL && g < 60; g++, w = 1 - w) {
      fresh.fill(0);
      let mv;
      if (w && plain) mv = theirMove(w); else { tradeDead(w); mv = move(hands[w], hands[1 - w]); }
      if (mv < 0) hands[w].fill(0); else put(w, mv);
      if (on !== ALL) fillUp(w);
    }
  }

  // The best choice for state: { play: { card, slot, points, capture } } or { trade: card } or { pass: true }, with
  // win (0..1, against the quick player) and games. null when there is nothing to choose from. budgetMs stops the
  // rounds early on a slow machine (0: never).
  // (The two judge differently and both can be wrong: the quick player of the games misses plans of a few turns, so the
  // games alone passed up a sure 7; the look-ahead sees those plans, but counts points and not wins. Together they won
  // more than either.)
  function choose(state, budgetMs) {
    if (!table) makeTable();
    const t0 = budgetMs ? Date.now() : 0;
    const mine = new Int8Array(14), theirs = new Int8Array(14), pool = new Int8Array(14).fill(4), locked = new Int8Array(14);
    let m0 = 0, j0 = 0, total = 0;
    for (let i = 0; i < 13; i++) {
      if (!filled(state.board, i)) continue;
      m0 |= 1 << i;
      if (state.board[i] === 'joker') { j0 |= 1 << i; pool[13]--; } else pool[i]--;
    }
    const take = (list, into) => { for (const c of list || []) { const id = idOf(c); if (id >= 0) { into[id]++; pool[id]--; } } };
    take(state.mine, mine); take(state.theirs, theirs);
    for (const c of state.locked || []) { const id = idOf(c); if (id >= 0) locked[id]++; }
    for (let i = 0; i < 14; i++) { if (pool[i] < 0) pool[i] = 0; total += pool[i]; }
    // Scores not read yet: level, with points to trade.
    const known = typeof state.score === 'number' && typeof state.theirScore === 'number';
    const near = typeof state.nearScore === 'number' && typeof state.nearTheirScore === 'number';
    const s0 = known ? state.score : near ? state.nearScore : 10, s1 = known ? state.theirScore : near ? state.nearTheirScore : 10;
    const mayTrade = typeof state.score !== 'number' || state.score >= 1;
    let list = [], swaps = [];
    for (let c = 0; c < 13; c++) if (mine[c] && (j0 >> c & 1 || !(m0 >> c & 1))) list.push({ mv: c * 16 + c });
    if (mine[13]) for (let s = 0; s < 13; s++) if (!(m0 >> s & 1)) list.push({ mv: 13 * 16 + s });
    if (!list.length) list.push({ mv: -1 });
    if (mayTrade) for (let c = 0; c < 13; c++) if (mine[c] > locked[c]) swaps.push({ swap: c });
    const asPlay = (mv) => {
      const card = mv >> 4 === 13 ? JOKER : RANKS[mv >> 4], slot = mv & 15, capture = card !== JOKER && state.board[slot] === 'joker';
      return { card, slot, points: capture ? 0 : points(state.board, slot), capture };
    };
    // What the look-ahead makes of each play, in points. The other side can trade a dead card for a draw on its next
    // turn (at a point), or holds an unread card.
    const theirDead = theirs.reduce((n, k, c) => n + (c < 13 && m0 >> c & 1 && !(j0 >> c & 1) ? k : 0), 0);
    const theirPoints = typeof state.theirScore === 'number' ? Math.floor(state.theirScore) : theirDead;
    const theirDraw = size(theirs) < HAND ? { cost: 0, n: 1 } : theirDead && theirPoints >= 1 ? { cost: 1, n: Math.min(theirDead, theirPoints) } : null;
    const aheadOf = (mv, them, depth) => {
      if (mv < 0) return 0;
      const c = mv >> 4, bit = 1 << (mv & 15), taken = c < 13 && (j0 & bit) !== 0;
      mine[c]--; if (taken) mine[13]++;
      const v = asPlay(mv).points + FADE * look(taken ? m0 : m0 | bit, taken ? j0 & ~bit : c === 13 ? j0 | bit : j0, mine, them, depth, false, theirDraw);
      mine[c]++; if (taken) mine[13]--;
      return v;
    };
    for (const a of list) a.ahead = aheadOf(a.mv, theirs, DEPTH - 1);
    let planned = -1;
    const game = (a, k) => {
      seed = (12345 + k * 7919) | 1; random(3); random(3);
      plain = state.house || k % 2 === 0;   // a person is played as either: the points now, or the quick player
      hands[0].set(mine); hands[1].set(theirs); deck.set(pool); left = total; on = m0; jk = j0; lead[0] = s0; lead[1] = s1;
      fillUp(1);   // cards of theirs that could not be read: any unseen ones
      let mv = a.mv;
      if (a.swap !== undefined) {
        hands[0][a.swap]--; lead[0]--;
        fresh.set(locked);
        const x = drawFor(0);
        if (x >= 0) fresh[x]++;
        tradeDead(0);
        // The best play already found stands unless the new card itself is the better one.
        mv = move(hands[0], hands[1]);
        if (planned >= 0 && hands[0][planned >> 4] > 0 && (mv < 0 || mv >> 4 !== x)) mv = planned;
      }
      if (mv < 0) hands[0].fill(0); else put(0, mv);
      if (on !== ALL) { fillUp(0); playOut(1); }
      const d = lead[0] - lead[1];
      a.sum += (d > 0 ? 1 : d === 0 ? 0.5 : 0) + MARGIN * d;
      a.won += d > 0 ? 1 : 0;
      a.n++;
    };
    const mean = (a) => a.sum / a.n + AHEAD * a.ahead;
    // Rounds of games; the better half goes on, down to the last two.
    const race = (all) => {
      for (const a of all) { a.sum = 0; a.won = 0; a.n = 0; }
      const step = GAMES >> 3;
      for (let k = 0; k < GAMES; k += step) {
        for (const a of all) for (let i = 0; i < step; i++) game(a, k + i);
        all.sort((x, y) => mean(y) - mean(x));
        if (all.length > 2) all = all.slice(0, Math.max(2, Math.ceil(all.length / 2)));
        if (budgetMs && Date.now() - t0 > budgetMs) break;
      }
      return all[0];
    };
    let best = race(list);
    planned = best.mv;
    // Any card may go for a new one, not only a dead one (it won 1 game in 100 more), but not the one about to be played.
    swaps = swaps.filter((a) => planned < 0 || a.swap !== planned >> 4 || mine[a.swap] > 1);
    for (const a of swaps) a.ahead = best.ahead;   // a trade keeps the play it is made before
    if (swaps.length) { const t = race(swaps); if (mean(t) > mean(best)) best = Object.assign({ then: planned }, t); }
    const out = { win: best.won / best.n, games: best.n };
    if (best.swap !== undefined) out.trade = RANKS[best.swap];
    if (planned >= 0) out.play = asPlay(planned); else out.pass = true;
    // Which of the other side's cards the play answers: those without which the look-ahead (two turns of it) would no
    // longer put it first, or not by as much, by a point and a half or more.
    out.about = [];
    if (planned >= 0 && list.length > 1) {
      const gap = (them) => {
        let own = 0, other = -Infinity;
        for (const a of list) { const v = aheadOf(a.mv, them, 2); if (a.mv === planned) own = v; else if (v > other) other = v; }
        return own - other;
      };
      const all = gap(theirs);
      for (let c = 0; c < 14; c++) {
        if (!theirs[c]) continue;
        const less = theirs.slice(); less[c] = 0;
        if (all - gap(less) >= 1.5) out.about.push(c === 13 ? JOKER : RANKS[c]);
      }
    }
    return out;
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

  // What kind of play the advice is (the owner's wishes of 2026-12-11 and 2026-12-25: say whether a play is for points
  // now, against the other side or for a bigger play later, and which of its cards it answers). { kind, line, about }, kind:
  // 'offensive' the most points this turn; 'blocking' it takes a slot the other side holds a card for; 'defensive' a bigger
  // play is passed up because it would open one for the other side; 'setup' fewer points now, for a better play later.
  // answers: the cards of the other side that made the difference to the choice (choose). about: those the kind is for,
  // each with the slot it would go on.
  function style(board, mine, theirs, play, answers) {
    const list = plays(board, mine).filter((p) => !p.capture);
    const top = list.reduce((m, p) => Math.max(m, p.points), 0), rank = RANKS[play.slot];
    const holds = (s) => [RANKS[s], JOKER].filter((c) => theirs.indexOf(c) >= 0).map((card) => ({ card, slot: s }));
    if (play.capture) {
      // Their card of that rank would take the Joker back first; otherwise the Joker is kept for a bigger play.
      if (theirs.indexOf(rank) >= 0) return { kind: 'blocking', about: [{ card: rank, slot: play.slot }], line: 'Blocking: it takes the Joker back before ' + THEM + ' can.' };
      return { kind: 'setup', about: [], line: 'Setup: 0 now, but the Joker can take a bigger slot later.' };
    }
    // A Joker on a slot whose card the other side holds does not keep it off: that card takes the Joker back.
    const theirsHere = canFill(theirs, play.slot, board) && play.points >= 4 && !(play.card === JOKER && theirs.indexOf(rank) >= 0) ? holds(play.slot) : [];
    // With the most points it is blocking only when their card there is what decided it.
    const decided = theirsHere.filter((t) => (answers || []).indexOf(t.card) >= 0);
    if (play.points >= top) {
      if (decided.length) return { kind: 'blocking', about: decided, line: 'Blocking: +' + play.points + ', and ' + THEM + ' would have taken it with a' + (/^(A|8)$/.test(decided[0].card) ? 'n ' : ' ') + decided.map((t) => name(t.card)).join(' or a ') + '.' };
      return { kind: 'offensive', about: [], line: 'Offensive: the most points this turn' + (theirsHere.length ? ', and it keeps ' + THEM + ' off that slot.' : '.') };
    }
    if (theirsHere.length) return { kind: 'blocking', about: theirsHere, line: 'Blocking: ' + THEM + ' could score ' + points(board, play.slot) + ' on ' + rank + ' next turn; this takes it first.' };
    // A bigger play now with a real card that would open a 7 the other side can fill. (A bigger Joker play passed up is
    // the Joker kept, below.)
    const after = apply(board, mine, play);
    for (const p of list) {
      if (p.card === JOKER || p.points <= play.points) continue;
      const b = apply(board, mine, p).board, open = opens(board, p).filter((s) => canFill(theirs, s, b));
      if (open.length) return { kind: 'defensive', about: [].concat(...open.map(holds)), line: 'Defensive: ' + name(p.card) + ' on ' + RANKS[p.slot] + ' scores more but opens a 7 for ' + THEM + '.' };
    }
    const sets = opens(board, play).filter((s) => !canFill(theirs, s, after.board) && canFill(after.hand, s, after.board));
    if (sets.length) return { kind: 'setup', about: [], line: 'Setup: it opens a 7 on ' + RANKS[sets[0]] + ' that only you can fill.' };
    if (play.card !== JOKER && jokers(mine)) return { kind: 'setup', about: [], line: 'Setup: the Joker is kept for a bigger slot later.' };
    const kept = list.filter((p) => p.points > play.points && !canFill(theirs, p.slot, board)).map((p) => name(p.card));
    return { kind: 'setup', about: [], line: 'Setup: ' + (kept.length ? kept.filter((v, i, a) => a.indexOf(v) === i).join(', ') + ' can wait (only you can fill ' + (kept.length > 1 ? 'those' : 'it') + '); this is ' : 'this is ') + 'the better play over the next turns.' };
  }

  // The advice for one moment of a game. state: { board: 13 x null|'card'|'joker', mine: [...], theirs: [...],
  // myTurn, locked: [cards drawn earlier this turn, which cannot be traded], score, theirScore: points when known,
  // house: the other side is the casino's House, not a person; nearScore, nearTheirScore: about what they are, while the log is behind; budgetMs: the most time for the games }.
  // A trade costs a point and the game refuses one at 0 points, so a known score caps the trades. Unknown cards ('?')
  // are left out of the look-ahead and named in a note.
  function advise(state) {
    const board = (state.board || []).slice(0, 13);
    while (board.length < 13) board.push(null);
    const all = (state.mine || []).slice(), unknown = all.filter((c) => c !== JOKER && slotOf(c) < 0).length;
    const mine = all.filter((c) => c === JOKER || slotOf(c) >= 0);
    const theirs = (state.theirs || []).filter((c) => c === JOKER || slotOf(c) >= 0);
    const locked = (state.locked || []).slice();
    // marks: the same advice for drawing on the cards (none while the game is over or the other side plays): the card to
    // play and its slot, the cards to trade, whether to turn the hand in, the kind of play and the other side's cards it
    // is about. A card that could not be read is never in it.
    const out = { trades: [], play: null, warnings: [], notes: [], lines: [], marks: null };
    if (full(board)) { out.lines.push('The board is full: the game is over.'); return out; }
    if (state.myTurn === false) {
      const threats = plays(board, theirs).filter((p) => p.points === 7);
      out.lines.push(OPPONENT + ' to play.');
      if (threats.length) out.lines.push('It can take 7 on ' + threats.map((p) => RANKS[p.slot]).filter((v, i, a) => a.indexOf(v) === i).join(', ') + '.');
      return out;
    }

    // The play, or the trade before it, that wins the most games played out from here.
    const pick = choose({ board, mine, theirs, locked, house: state.house, score: state.score, theirScore: state.theirScore, nearScore: state.nearScore, nearTheirScore: state.nearTheirScore }, state.budgetMs || 0);
    const best = pick.play ? pick.play : null;

    // Trades: dead cards (their slot holds a real card), and a second copy of the card about to be played, when the
    // games played out say that trading first wins more. A card drawn earlier this turn cannot be traded.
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
    // A won game needs no trade, whatever the count of games says.
    const chosen = safe || full(after.board) ? null : pick.trade || null;
    if (chosen && !dead.some((d) => d.card === chosen)) dead.push({ card: chosen, why: count(mine, chosen) > 1 ? 'a second ' + name(chosen) : 'a new card wins more often here' });
    dead.sort((x, y) => (y.card === chosen ? 1 : 0) - (x.card === chosen ? 1 : 0));
    const budget = typeof state.score === 'number' ? Math.max(0, Math.floor(state.score)) : Infinity;
    let broke = false;
    for (const d of dead) {
      const li = usable.indexOf(d.card);
      if (li >= 0) { usable.splice(li, 1); out.notes.push(name(d.card) + ' was just drawn: it can\'t be traded this turn.'); continue; }
      // 1, not 0.75: in 10,000 simulated games per setting (self-play against a model of the House) it scored higher.
      // (2026-12-25) Now only when the games played out are for a trade; that card first, the others by the same rule.
      if (chosen && (d.card === chosen || worth >= 1)) { if (out.trades.length < budget) out.trades.push(d); else broke = true; }
    }
    if (broke) out.notes.unshift(budget ? 'Only ' + budget + ' trade' + (budget > 1 ? 's' : '') + ': each costs a point.' : 'No trades at 0 points: the game refuses them.');
    if (safe && dead.length) out.notes.unshift('Your lead is safe whatever comes: no trades needed.');
    else if (dead.length && !out.trades.length && !chosen && !locked.length) out.notes.push(budget ? 'Keep the dead cards: a new card would not win more than the point it costs.' : 'No trades at 0 points: the game refuses them.');

    // (2026-12-20, the coach review) No card to place: 'Trade all & end turn' is free, so no list of paid trades before it
    // (it advised "Trade first: J, 10, 2" then "trade all & end turn", three points for nothing). A paid trade only when a
    // new card could be placed this turn and is worth more than the point: one card at a time, with the chance.
    if (!best) {
      out.trades = [];
      out.notes = out.notes.filter((n) => /just drawn/.test(n));   // the notes on paid trades are about the list not given
      const t = chosen ? dead.find((d) => d.card === chosen) : null;
      const hit = t && budget >= 1 ? playChance(board, mine, theirs) : 0;
      if (t && hit > 0) {
        out.trades.push(t);
        out.lines.push('No card can be placed. Trade ' + name(t.card) + ' (-1 point) for a ' + Math.round(100 * hit) + '% chance of one to play; else trade all & end turn.');
      } else out.lines.push('No card can be placed: trade all & end turn.');
      // (2026-12-25, the owner's game: "No card can be placed" with two unread Jokers in hand, twice, +7 each) With a card
      // unread nobody can say so. What to look for instead: a Joker, or a card of an open slot.
      out.marks = { play: null, trade: out.trades.map((x) => x.card), turnin: !out.trades.length, type: null, about: [] };
      if (unknown) {
        const open = RANKS.filter((r, s) => board[s] !== 'card');
        out.trades = [];
        out.marks = null;
        out.lines = [(unknown > 1 ? unknown + ' of your cards were' : 'One of your cards was') + ' not read. If ' + (unknown > 1 ? 'one' : 'it') + ' is a Joker or ' + (open.length > 5 ? 'fits an open slot' : open.join(', ')) + ', play it; else trade all & end turn.'];
      }
      return out;
    }
    if (out.trades.length) out.lines.push('Trade first: ' + out.trades.map((t) => name(t.card) + ' (' + t.why + ')').join(', ') + '.');
    out.play = { card: best.card, slot: best.slot, points: best.points, capture: best.capture };
    out.win = Math.round(pick.win * 100) / 100;   // of the games played out, against the quick player: a guide, not the odds at the table
    let line = (out.trades.length ? 'Then play ' : 'Play ') + name(best.card) + ' on ' + RANKS[best.slot] + ': ';
    if (best.capture) line += 'takes back the Joker there (0 now, a Joker for later).';
    else line += '+' + best.points + ' (' + why(board, best.slot) + ').';
    out.lines.push(line);
    out.style = style(board, mine, theirs, best, pick.about);
    out.marks = { play: { card: best.card, slot: best.slot }, trade: out.trades.map((x) => x.card), turnin: false, type: out.style.kind, about: out.style.about };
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
    // A slot only you can fill can wait; a 7 both can fill should go first.
    const holds = plays(board, mine).filter((p) => p.card !== JOKER && !p.capture && p.slot !== best.slot && !canFill(theirs, p.slot, board));
    if (holds.length && !out.warnings.length) {
      const { left, total } = unseen(board, mine, theirs);
      const odds = holds.map((p) => total ? (left[RANKS[p.slot]] + left[JOKER]) / total : 0);
      const risk = Math.round(100 * Math.max.apply(null, odds));
      out.notes.push('Only you can fill ' + holds.map((p) => RANKS[p.slot]).filter((v, i, a) => a.indexOf(v) === i).join(', ') + ' now' + (risk ? ' (a ' + risk + '% chance each draw gives your opponent one).' : '.'));
    }
    if (unknown) out.notes.unshift(unknown + ' of your cards could not be read: check ' + (unknown > 1 ? 'them' : 'it') + ' yourself.');
    for (const w of out.warnings) out.lines.push(w);
    return out;
  }

  // The card a log id stands for: 1-52 four suits of A..K, 53-56 Jokers.
  function cardOfId(id) {
    const n = Number(id);
    if (!(n >= 1 && n <= 56)) return null;
    return n > 52 ? JOKER : RANKS[(n - 1) % 13];
  }

  const api = { RANKS, JOKER, points, plays, apply, search, unseen, choose, drawWorth, playChance, opens, advise, cardOfId, slotOf, maxTake };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPortau = api;
})(typeof window !== 'undefined' ? window : globalThis);
