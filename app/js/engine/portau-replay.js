// Pantheon engine: a finished game of Portau, set out move by move, for the table that shows it again (2026-12-25, the
// owner: "its own virtual copy of the table that can show each turn that was played, including shuffling cards or
// turning in a hand"). It takes a game as the helper kept it (Pantheon.PortauGames.psm1) and gives the table after each
// move, and the figures of the game. Pure functions: no page, no file, no request.
//
// What is certain and what is not. The game's log names every card put down, its slot, every card traded (that one was,
// not which) and every hand turned in. The hands were read off the screen, and a reading can be wrong or missing. So
// each card of a hand carries how it is known:
//   'log'    the log names it: it was played from this hand
//   'read'   read off the screen, and nothing speaks against it
//   'doubt'  read, but the readings differ, or the log or the count of cards in the deck speaks against it
//   'none'   not read ('?')
// Nothing is filled in by a guess: a card nobody saw stays '?'.
//
// A game: { startedAt, endedAt, outcome, first, start (slot of the first card, -1: not seen), steps: [{ at, who, do:
// 'play' | 'trade' | 'turnin', card, slot, suit }], looks: [{ at, who, cards, suits }] (a hand each time it read differently), tips:
// [{ at, lines, marks }] (the coach's advice, each time it changed; marks: see marksOf) }. who: 'me' or 'them'. card null: the log did not name it.
// suit: 0 to 3 by the log's card ids (null: not known): of a card put down from the log, of one in a hand from the screen
// (suits: a sign a card, '0?31'; games kept before 2026-12-25 have none). No suit is ever made up.
'use strict';

(function (global) {
  const P = global.PantheonPortau || (typeof require === 'function' ? require('./portau.js') : null);
  const JK = P.JOKER, HAND = 4, COPIES = 4;
  // (House game 1 of 2026-12-25) A Jack was read as a Joker for turns on end, and a Queen as a Joker: neither is taken on
  // the reader's word alone. Once new games show that it tells them apart, this list can be emptied.
  const TWINS = ['J', JK];
  const EARLY = 1000;   // the screen can show a move a little before the log's time of it: a hand read then is not from before it

  const TYPES = ['offensive', 'defensive', 'blocking', 'setup'];
  const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);   // (one entry alone may come as itself)
  const known = (s) => Number.isInteger(s);
  // Where a hand has a card: the one of that suit when it is known, else one whose suit is not, else any.
  const has = (hand, card, suit) => {
    if (known(suit)) for (const s of [(c) => c.suit === suit, (c) => !known(c.suit)]) { const i = hand.findIndex((c) => c.card === card && s(c)); if (i >= 0) return i; }
    return hand.findIndex((c) => c.card === card);
  };

  // The cards of a that b lacks, each counted: what left the hand (a before, b after) or came to it (the other way). Two of
  // one rank with different suits are two cards; a suit not known fits any.
  function lacking(a, b) {
    const left = b.slice();
    const rest = a.filter((c) => { const i = left.findIndex((d) => d.card === c.card && known(c.suit) && d.suit === c.suit); if (i >= 0) left.splice(i, 1); return i < 0; });
    return rest.filter((c) => { const i = left.findIndex((d) => d.card === c.card && !(known(c.suit) && known(d.suit))); if (i >= 0) left.splice(i, 1); return i < 0; });
  }

  // The suits of a look by place; a Joker has none.
  const suitsOf = (l) => l.cards.map((c, i) => (c !== '?' && c !== JK && /^[0-3]$/.test(String(l.suits || '')[i] || '') && l.suits.length === l.cards.length ? +l.suits[i] : null));

  // One side's hand between two of its moves: the last of its fullest readings after from, up to until. A place whose
  // readings differ is in doubt. null when nothing was read in that time.
  function handIn(looks, from, until) {
    const seen = looks.filter((l) => l.at > from && l.at <= until && list(l.cards).length);
    if (!seen.length) return null;
    const most = Math.max(...seen.map((l) => l.cards.length)), whole = seen.filter((l) => l.cards.length === most), full = whole.map((l) => l.cards), suits = whole.map(suitsOf);
    return full[full.length - 1].map((card, i) => {
      const kinds = [...new Set(full.map((h) => h[i]).filter((c) => c !== '?'))];
      if (card === '?') return kinds.length ? { card: kinds[kinds.length - 1], how: 'doubt' } : { card: '?', how: 'none' };
      const signs = [...new Set(suits.filter((s, k) => full[k][i] === card).map((s) => s[i]).filter(known))];
      return { card, how: kinds.length > 1 || TWINS.includes(card) ? 'doubt' : 'read', suit: signs.length === 1 ? signs[0] : null };
    });
  }

  // One side's hands: [0] as the game began, [k] after its k-th move. moves: its steps, in order.
  function handsOf(game, who, moves) {
    const looks = list(game.looks).filter((l) => l.who === who);
    if (!looks.length) return null;   // the screen was not read in this game
    const hands = [], unread = () => ({ card: '?', how: 'none' });
    for (let k = 0; k <= moves.length; k++) {
      const from = k ? moves[k - 1].at : -Infinity, until = k < moves.length ? moves[k].at - EARLY : Infinity;
      let hand = handIn(looks, from, until);
      if (!hand) {
        // Not read between two moves: what is left of the hand before, and a new card not known.
        const before = k ? hands[k - 1].map((c) => ({ card: c.card, how: c.how, suit: c.suit })) : [];
        const m = k ? moves[k - 1] : null;
        if (m && m.do === 'play') {
          const i = has(before, m.card, m.suit);
          if (i >= 0) before[i] = unread(); else for (const c of before) c.how = c.card === '?' ? 'none' : 'doubt';
          hand = before;
        } else if (m && m.do === 'trade') hand = before.map((c) => ({ card: c.card, how: c.card === '?' ? 'none' : 'doubt' }));
        else hand = Array.from({ length: HAND }, unread);
      }
      hands.push(hand);
    }
    // The log's word on each card played, from the last to the first, so that what it says also mends the hands before.
    for (let k = moves.length - 1; k >= 0; k--) {
      const m = moves[k], hand = hands[k];
      if (m.do !== 'play' || !m.card) continue;
      if (m.took) {
        // The Joker taken back is in the hand after it.
        const after = hands[k + 1];
        if (has(after, JK) < 0) { let i = has(after, '?'); if (i < 0) i = has(after, 'J'); if (i >= 0) after[i] = { card: JK, how: 'doubt' }; }
      }
      let i = has(hand, m.card, m.suit);
      if (i < 0) {
        const twin = m.card === JK ? 'J' : m.card === 'J' ? JK : null;   // the two the reader takes for one another
        const gone = lacking(hand, hands[k + 1]);
        i = has(hand, '?');
        if (i < 0 && twin) i = has(hand, twin);
        if (i < 0 && gone.length === 1) i = hand.indexOf(gone[0]);
        if (i < 0) { for (const c of hand) if (c.how === 'read') c.how = 'doubt'; continue; }
        // The same card, read the same way, in the hands before: it was there as long as no move could have brought it.
        const as = hand[i].card;
        for (let b = k - 1; b >= 0; b--) {
          const past = hands[b], n = past.filter((c) => c.card === as).length - (moves[b].do === 'play' && moves[b].card === as ? 1 : 0);
          if (moves[b].do === 'turnin' || n < hands[b + 1].filter((c, q) => c.card === as || (b + 1 === k && q === i)).length) break;
          const at = has(past, as);
          if (at < 0) break;
          past[at] = { card: m.card, how: 'doubt' };
          if (as === '?' && n > 1) break;   // which of the unread cards it was is not known further back
        }
      }
      else if (hands.length) {
        // Read right: the same card in the hands before it was there too, as long as there was only one and no move brought it.
        for (let b = k - 1; b >= 0 && moves[b].do !== 'turnin'; b--) {
          const same = hands[b].filter((c) => c.card === m.card);
          if (same.length !== 1 || hands[b + 1].filter((c) => c.card === m.card).length !== 1 || (moves[b].do === 'play' && moves[b].card === m.card)) break;
          if (moves[b].do === 'trade' && has(hands[b], m.card) !== has(hands[b + 1], m.card)) break;   // it may have gone and another come
          same[0].how = 'log'; same[0].suit = m.suit;
        }
      }
      hand[i] = { card: m.card, how: 'log', played: true, suit: m.suit };
    }
    return hands;
  }

  // The table after each move. frames[0] is the table as the game began.
  function build(game) {
    const steps = list(game.steps).filter((s) => s && (s.who === 'me' || s.who === 'them')).map((s) => ({ at: s.at, who: s.who, do: s.do, card: s.card || null, slot: Number.isInteger(s.slot) ? s.slot : -1, suit: Number.isInteger(s.suit) && s.suit >= 0 && s.suit < 4 ? s.suit : null }));
    const start = Number.isInteger(game.start) && game.start >= 0 && game.start < 13 ? game.start : -1;
    const board = new Array(13).fill(null), kinds = () => board.map((c) => (c ? (c.card === JK ? 'joker' : 'card') : null));
    if (start >= 0) board[start] = { card: P.RANKS[start], who: null };
    const score = { me: 0, them: 0 }, frames = [];
    let sure = start >= 0, turn = 1, turnOf = steps.length ? steps[0].who : game.first || null;
    frames.push({ n: 0, at: game.startedAt, turn: 0, who: null, do: 'start', board: board.slice(), me: 0, them: 0, sure });
    for (const s of steps) {
      if (s.who !== turnOf) { turnOf = s.who; turn++; }
      const f = { n: frames.length, at: s.at, turn, who: s.who, do: s.do, card: s.card, slot: s.slot, points: 0 };
      if (s.do === 'trade') { score[s.who]--; f.points = -1; }
      else if (s.do === 'play') {
        if (!s.card || s.slot < 0 || s.slot > 12) { sure = false; s.card = f.card = null; }
        else {
          const there = board[s.slot];
          s.took = f.took = !!there && there.card === JK && s.card !== JK;
          f.points = there ? 0 : P.points(kinds(), s.slot);
          score[s.who] += f.points;
          board[s.slot] = { card: s.card, who: s.who, suit: s.suit };
        }
      }
      f.board = board.slice(); f.me = score.me; f.them = score.them; f.sure = sure;
      frames.push(f);
    }
    const tips = list(game.tips);
    for (const who of ['me', 'them']) {
      const moves = steps.filter((s) => s.who === who), hands = handsOf(game, who, moves);
      let k = 0;
      for (const f of frames) {
        if (f.who === who) {
          k++;
          if (hands) {
            const before = hands[k - 1], after = hands[k];
            f.before = before;
            if (f.do === 'trade') {
              const out = lacking(before, after), got = lacking(after, before);
              if (out.length === 1 && got.length === 1) { if (out[0].card !== '?') f.out = out[0]; if (got[0].card !== '?') f.got = [got[0]]; }
            } else if (f.do === 'turnin') f.got = after.filter((c) => c.card !== '?');
            else if (f.card) { const kept = before.filter((c) => !c.played).concat(f.took ? [{ card: JK }] : []), got = lacking(after, kept); if (got.length === 1 && got[0].card !== '?') f.got = got; }
          }
        }
        f[who === 'me' ? 'mine' : 'theirs'] = hands ? hands[k] : null;
      }
    }
    // More of one card in sight than the deck has: some of those readings are wrong, and nobody can say which.
    // (On copies: a hand stands in several tables, and is in doubt only where the count says so.)
    for (const f of frames) {
      const n = {}, add = (c) => { if (c && c.card !== '?') n[c.card] = (n[c.card] || 0) + 1; };
      f.board.forEach(add); (f.mine || []).forEach(add); (f.theirs || []).forEach(add);
      // (each rank and suit is in the deck once: of two alike the log's is right, and the read one's suit is left off)
      const twice = {}, sign = (c) => c.card + ':' + c.suit;
      for (const c of [...f.board, ...(f.mine || []), ...(f.theirs || [])]) if (c && known(c.suit)) twice[sign(c)] = (twice[sign(c)] || 0) + 1;
      const over = (c) => {
        const suit = known(c.suit) && twice[sign(c)] > 1 && c.how !== 'log' ? null : c.suit;
        return n[c.card] > COPIES && c.how === 'read' ? { card: c.card, how: 'doubt', suit } : suit === c.suit ? c : Object.assign({}, c, { suit });
      };
      if (f.mine) f.mine = f.mine.map(over);
      if (f.theirs) f.theirs = f.theirs.map(over);
    }
    // The coach's last word before each of your moves.
    let shown = frames[0].at;
    for (const f of frames) {
      if (f.who === 'me') { const t = tips.filter((x) => x.at > shown && x.at <= f.at).pop(); if (t) { f.tip = list(t.lines); f.marks = marksOf(t.lines, t.marks); f.followed = followed(f); } }
      if (f.do !== 'start') shown = f.at;
    }
    return { frames, sure, hands: !!(frames[0].mine || frames[0].theirs) };
  }

  // What the coach calls for, to be marked on the cards: { play: { card, slot } | null, trade: [cards], turnin, type:
  // 'offensive' | 'defensive' | 'blocking' | 'setup' | null, about: [{ card, slot }] (the other side's cards it is about) }.
  // given: the same from the coach itself, which knows why it chose the move. Without it (a game kept before the coach
  // told it) what its lines say is read, and what they do not say is left out.
  function marksOf(lines, given) {
    if (given) return { play: given.play || null, trade: list(given.trade), turnin: !!given.turnin, type: TYPES.includes(given.type) ? given.type : null, about: list(given.about) };
    const text = list(lines).join(' '), code = (s) => (s === 'Joker' ? JK : s);
    const trades = /Trade first: (.+?)\.(?: |$)/.exec(text), one = /placed\. Trade (Joker|10|[2-9AJQK]) \(/.exec(text), play = /(?:Then p|P)lay (Joker|10|[2-9AJQK]) on (10|[2-9AJQK]):/.exec(text);
    const type = play ? /(?:^| )(Offensive|Defensive|Blocking|Setup): /.exec(text) : null;
    return { play: play ? { card: code(play[1]), slot: P.slotOf(play[2]) } : null,
      trade: trades ? trades[1].split(/, (?=(?:Joker|10|[2-9AJQK]) \()/).map((s) => code(s.split(' ')[0])) : one ? [code(one[1])] : [],
      turnin: !play && !one && /trade all & end turn/i.test(text) && !/not read/.test(text), type: type ? type[1].toLowerCase() : null, about: [] };
  }

  // What a card put on each slot would score now, by the coach's own rule (PantheonPortau.points): 2, 4 or 7; 0 where a
  // Joker lies, which the slot's own card takes back for no points; null where a card lies. board: a frame's.
  function worth(board) {
    const kinds = board.map((c) => (c ? (c.card === JK ? 'joker' : 'card') : null));
    return kinds.map((k, i) => (k === 'card' ? null : k === 'joker' ? 0 : P.points(kinds, i)));
  }

  // The mark of each card of a hand: 'play', 'trade' or null, by place. A card that is in doubt or not read gets none.
  function markHand(hand, marks) {
    const out = (hand || []).map(() => null), sure = (c) => c.how === 'read' || c.how === 'log';
    const put = (card, what) => { const i = (hand || []).findIndex((c, k) => !out[k] && c.card === card && sure(c)); if (i >= 0) out[i] = what; };
    if (!marks) return out;
    if (marks.play) put(marks.play.card, 'play');
    for (const c of marks.trade) put(c, 'trade');
    return out;
  }
  // Which cards of the other side's hand the advice is about, by place.
  function markAbout(hand, marks) {
    const left = marks ? marks.about.map((x) => x.card) : [];
    return (hand || []).map((c) => { const i = c.how === 'read' || c.how === 'log' ? left.indexOf(c.card) : -1; if (i < 0) return false; left.splice(i, 1); return true; });
  }

  // Whether a move of yours was what the coach said: true, false, or null when its words name no card or move, or the
  // card traded was not seen.
  function followed(f) {
    const m = f.marks;
    if (!m.play && !m.trade.length) return m.turnin ? f.do === 'turnin' : null;
    if (f.do === 'trade') return !m.trade.length ? false : f.out && f.out.how !== 'doubt' ? m.trade.includes(f.out.card) : null;
    if (f.do === 'turnin') return !m.play;   // with nothing to place: trade one card, or all of them
    if (!m.play) return false;
    return !m.trade.length && f.card === m.play.card && f.slot === m.play.slot;
  }

  // The figures of a game, from its frames.
  function summary(game, built) {
    const b = built || build(game), last = b.frames[b.frames.length - 1];
    const side = (who) => {
      const own = b.frames.filter((f) => f.who === who), plays = own.filter((f) => f.do === 'play' && f.card), n = (p) => plays.filter((f) => !f.took && f.points === p).length;
      return { score: last[who], plays: plays.length, sevens: n(7), fours: n(4), twos: n(2), trades: own.filter((f) => f.do === 'trade').length, turnins: own.filter((f) => f.do === 'turnin').length,
        jokers: plays.filter((f) => f.card === JK).length, taken: plays.filter((f) => f.took).length };
    };
    const lead = last.me - last.them, ahead = Math.sign(lead);
    // The move after which the winner was never level or behind again.
    let turning = null;
    if (ahead && b.sure) for (const f of b.frames) { if (Math.sign(f.me - f.them) !== ahead) turning = null; else if (!turning) turning = f; }
    const said = b.frames.filter((f) => typeof f.followed === 'boolean');
    return { outcome: game.outcome === 'left' ? 'left' : ahead > 0 ? 'won' : ahead < 0 ? 'lost' : 'tie', sure: b.sure, turns: last.turn, moves: b.frames.length - 1,
      ms: game.endedAt > game.startedAt ? game.endedAt - game.startedAt : null, me: side('me'), them: side('them'),
      turning: turning && turning.do !== 'start' ? turning.n : null, advised: said.length, followed: said.filter((f) => f.followed).length };
  }

  const name = (c) => (c === JK ? 'Joker' : c), a = (c) => (c === 'A' || c === '8' ? 'an ' : 'a ') + name(c);
  const maybe = (c) => a(c.card) + (c.how === 'doubt' ? ' (not sure)' : '');
  // One move in words. The same words are the list's, the table's and a screen reader's.
  function words(f) {
    if (f.do === 'start') return 'The table as the game began';
    const who = f.who === 'me' ? 'You' : 'Your opponent';
    const drew = f.got && f.got.length ? f.got.map(maybe).join(', ') : '';
    if (f.do === 'trade') return who + (f.out ? ' shuffled ' + maybe(f.out) : ' shuffled a card') + (drew ? ' for ' + drew : '') + ': \u22121';
    if (f.do === 'turnin') return who + ' turned in the whole hand' + (drew ? ' and drew ' + drew : '');
    if (!f.card) return who + ' played a card the log didn\u2019t name';
    if (f.took) return who + ' put ' + a(f.card) + ' in the Joker\u2019s place and took the Joker back: 0';
    return who + ' played ' + a(f.card) + (f.card === JK ? ' on ' + P.RANKS[f.slot] : '') + ': +' + f.points;
  }

  // Who was played, from the record's rows ({ startedAt, name, house, outcome, me, them }): [{ who: 'name' | 'house' |
  // 'unknown', name, games, won, lost, tie, left, mine, theirs, last }], the one played last first. A game that ended early
  // ('left') counts as a game, but neither as won nor lost, and its score is not in the averages (mine, theirs: null when
  // no game was played out). The same name in other capitals is the same player; a changed name is a new one.
  function record(rows) {
    const by = new Map();
    for (const r of list(rows)) {
      if (!r) continue;
      const who = r.house ? 'house' : r.name ? 'name' : 'unknown', key = who + ':' + (who === 'name' ? String(r.name).toLowerCase() : '');
      const x = by.get(key) || { who, name: null, games: 0, won: 0, lost: 0, tie: 0, left: 0, mine: 0, theirs: 0, last: 0 };
      by.set(key, x);
      x.games++;
      const ended = ['won', 'lost', 'tie'].includes(r.outcome);
      x[ended ? r.outcome : 'left']++;
      if (ended) { x.mine += Number(r.me) || 0; x.theirs += Number(r.them) || 0; }
      if (r.startedAt >= x.last) { x.last = r.startedAt; if (who === 'name') x.name = String(r.name); }
    }
    return [...by.values()].map((x) => { const n = x.won + x.lost + x.tie; return Object.assign(x, { mine: n ? x.mine / n : null, theirs: n ? x.theirs / n : null }); }).sort((a, b) => b.last - a.last);
  }

  const api = { build, summary, words, marksOf, markHand, markAbout, worth, name, record };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPortauReplay = api;
})(typeof window !== 'undefined' ? window : globalThis);
