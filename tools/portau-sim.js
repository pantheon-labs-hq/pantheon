// Plays Portau against itself on made-up deals, to measure one version of the advice (app/js/engine/portau.js) against
// another. A developer's tool: node only, reads the two engine files it is given, writes nothing, contacts nothing.
//
//   node tools/portau-sim.js <engine A> <engine B, "real" or "house"> [games] [seed]
//   git show master:app/js/engine/portau.js > /tmp/before.js
//   node tools/portau-sim.js app/js/engine/portau.js /tmp/before.js 2000
//
// "house" is a made-up opponent, NOT the game's House, whose way of playing is not known: it takes a 7 when it can,
// trades a dead card when it holds two, else plays its highest score. Every deal is played twice, each side starting
// once. "real" is the House as it was seen to play (likeHouse() below); measure against that first. The advice's own
// made-up games play the other side the same way, so a House that plays otherwise would lower the figure. The rules are
// those in the engine's file; what is not certain about them is said there ("Games played out").
'use strict';
const path = require('path');
const { fork } = require('child_process');
const os = require('os');

const [, , fileA, fileB, gamesArg, seedArg, part] = process.argv;
if (!fileA || !fileB) { console.error('node tools/portau-sim.js <engine A> <engine B, "real" or "house"> [games] [seed]'); process.exit(2); }
const games = Number(gamesArg) || 1000, first = Number(seedArg) || 1;

function load(file) { return file === 'house' || file === 'real' ? null : require(path.resolve(file)); }

function run(from, to) {
  const engines = [load(fileA), load(fileB)], P = engines[0] || engines[1];
  let s = 1;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  // The game's House as it played 32 turns in five games of 2026-12-25: always the most points it can score now; when
  // that is 2 or less it trades a card that fits nowhere about one time in three, and with nothing to place it trades
  // until something fits.
  function likeHouse(st) {
    const top = P.plays(st.board, st.mine).reduce((x, p) => (!x || p.points > x.points || (p.points === x.points && rnd() < 0.5) ? p : x), null);
    const dead = st.mine.slice();
    for (const c of st.locked) dead.splice(dead.indexOf(c), 1);
    const swap = dead.filter((c) => c !== 'JK' && st.board[P.slotOf(c)] === 'card');
    if (st.score > 0 && swap.length && (!top || (top.points <= 2 && rnd() < 0.35))) return { trade: swap[Math.floor(rnd() * swap.length)] };
    return { play: top };
  }
  // What a side does now: { trade: card } or { play } or {} (trade all & end turn).
  function decide(engine, st, file) {
    if (file === 'real') return likeHouse(st);
    if (engine) {
      const a = engine.advise(st);
      return a.trades.length ? { trade: a.trades[0].card } : { play: a.play };
    }
    const list = P.plays(st.board, st.mine), top = (l) => l.reduce((x, p) => (!x || p.points > x.points ? p : x), null);
    const real = top(list.filter((p) => p.card !== 'JK')), joker = top(list.filter((p) => p.card === 'JK'));
    if (real && real.points === 7) return { play: real };
    if (joker && joker.points === 7) return { play: joker };
    const dead = st.mine.filter((c) => c !== 'JK' && st.board[P.slotOf(c)] === 'card' && st.locked.indexOf(c) < 0);
    if (dead.length > 1 && st.score > 0) return { trade: dead[0] };
    return { play: real && (real.points || !joker) ? real : joker || real };
  }
  const out = { n: 0, won: 0, tied: 0, lead: 0, ms: [] };
  for (let g = from; g < to; g++) {
    s = first * 7919 + (g >> 1) * 977;
    for (let i = 0; i < 5; i++) rnd();
    let deck = []; for (let i = 1; i <= 56; i++) deck.push(P.cardOfId(i));
    shuffle(deck);
    let thrown = [];
    const draw = () => { if (!deck.length) { deck = shuffle(thrown); thrown = []; } return deck.pop(); };
    const board = new Array(13).fill(null), hands = [[], []], score = [0, 0];
    let start = draw(); while (start === 'JK') { deck.unshift(start); start = draw(); }
    board[P.slotOf(start)] = 'card';
    for (let i = 0; i < 4; i++) { hands[0].push(draw()); hands[1].push(draw()); }
    let w = g & 1;
    for (let turn = 0; turn < 80 && board.some((x) => !x); turn++, w = 1 - w) {
      const locked = [];
      for (;;) {
        const st = { board: board.slice(), mine: hands[w].slice(), theirs: hands[1 - w].slice(), myTurn: true, locked: locked.slice(), score: score[w], theirScore: score[1 - w], house: (w ? fileA : fileB) === 'real' };
        const t0 = process.hrtime.bigint(), a = decide(engines[w], st, w ? fileB : fileA);
        if (w === 0) out.ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
        if (a.trade && score[w] > 0) {
          hands[w].splice(hands[w].indexOf(a.trade), 1); thrown.push(a.trade); score[w]--;
          const c = draw(); if (c) { hands[w].push(c); locked.push(c); }
          continue;
        }
        if (a.play) {
          const p = a.play;
          hands[w].splice(hands[w].indexOf(p.card), 1);
          if (p.capture) hands[w].push('JK'); else score[w] += p.points;
          board[p.slot] = p.card === 'JK' ? 'joker' : 'card';
        } else { thrown.push(...hands[w]); hands[w] = []; }
        while (hands[w].length < 4) { const c = draw(); if (!c) break; hands[w].push(c); }
        break;
      }
    }
    const d = score[0] - score[1];
    out.n++; out.lead += d; if (d > 0) out.won++; else if (!d) out.tied++;
  }
  return out;
}

if (part) { const [from, to] = part.split('-').map(Number); process.send(run(from, to), () => process.exit(0)); } else {
  const kids = Math.max(1, Math.min(os.cpus().length, 8)), step = 2 * Math.ceil(games / kids / 2), jobs = [];
  for (let from = 0; from < games; from += step) {
    jobs.push(new Promise((ok, no) => {
      const k = fork(__filename, [fileA, fileB, String(games), String(first), from + '-' + Math.min(games, from + step)]);
      let got = null; k.on('message', (m) => { got = m; }); k.on('exit', () => (got ? ok(got) : no(new Error('A part of the games failed'))));
    }));
  }
  Promise.all(jobs).then((all) => {
    const sum = (k) => all.reduce((a, r) => a + r[k], 0), n = sum('n'), p = (sum('won') + sum('tied') / 2) / n;
    const ms = [].concat(...all.map((r) => r.ms)).sort((a, b) => a - b), at = (q) => ms[Math.min(ms.length - 1, Math.floor(ms.length * q))].toFixed(1);
    console.log(`A won ${(100 * p).toFixed(1)}% of ${n} made-up games (a tie as half; +/- ${(196 * Math.sqrt(p * (1 - p) / n)).toFixed(1)}), average lead ${(sum('lead') / n).toFixed(2)}; A's advice took ${at(0.5)} ms (middle), ${at(0.95)} (95%), ${at(1)} (longest)`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
