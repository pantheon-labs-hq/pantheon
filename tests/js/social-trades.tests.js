// Tests for trades with friends (app/js/engine/social-trades.js, social step 3, piece 12): the wishlist from typed lines
// and goals (untradeable parts never on it), spares counted after what goals use and what is kept, untradeable items
// never offered, matches both ways, the whisper text, and the content kinds. Made-up items and players; no prices.
'use strict';

(function (T) {
  const H = window.PantheonHelpTrades, E = window.PantheonEnvelope;
  const tradable = name => /Prime|Arcane|Serration/.test(name);

  T('help trades: the wishlist: typed lines ("2 x Name" or a name) and the goals\' tradeable parts, each once with the larger count', () => {
    const w = H.wishMine('Arcane Energize\n2 x Nikana Prime Hilt\n\n  arcane energize  \n3x Bad', [{ part: 'Nikana Prime Hilt', n: 1 }, { part: 'Neural Sensors', n: 4 }, { part: 'Lavos Prime Neuroptics Blueprint', n: 1 }], tradable, 7);
    const by = Object.fromEntries(w.items.map(x => [x.item, x.n]));
    return w.updated === 7 && by['Arcane Energize'] === 2 && by['Nikana Prime Hilt'] === 2 && by['Lavos Prime Neuroptics Blueprint'] === 1 && !('Neural Sensors' in by)
      && by['Bad'] === 3 && w.items.length === 4;
  });

  T('help trades: tradeables are what is held beyond what goals use and what is kept; untradeable things are never offered', () => {
    const t = H.tradeablesMine([
      { item: 'Nikana Prime Hilt', id: 'a', held: 3, use: 1, keep: 1 },
      { item: 'Serration', id: 'b', held: 2, use: 0, keep: 1, rank: 10 },
      { item: 'Neural Sensors', id: 'c', held: 50, use: 0, keep: 0 },
      { item: 'Lavos Prime Systems Blueprint', id: 'd', held: 1, use: 1, keep: 0 }
    ], (id, name) => tradable(name), 9);
    return t.items.length === 2 && t.items[0].item === 'Nikana Prime Hilt' && t.items[0].n === 1 && t.items[1].item === 'Serration' && t.items[1].rank === 10 && t.updated === 9;
  });

  T('help trades: matches both ways, as many as both sides have and want; the whisper lines', () => {
    const mine = { items: [{ item: 'Serration', n: 1, rank: 10 }, { item: 'Nikana Prime Hilt', n: 3 }] }, theirWish = { items: [{ item: 'nikana prime hilt', n: 2 }, { item: 'Arcane Energize', n: 1 }] };
    const m = H.matches(mine, theirWish), none = H.matches(mine, { items: [] });
    return m.length === 1 && m[0].item === 'Nikana Prime Hilt' && m[0].n === 2 && m[0].have === 3 && m[0].want === 2 && none.length === 0
      && H.whisper('Ana', 'Nikana Prime Hilt', true) === '/w Ana Hi! I have Nikana Prime Hilt for your wishlist. Want to trade?'
      && H.whisper('Ana', 'Arcane Energize', false) === '/w Ana Hi! Do you still have a spare Arcane Energize? It is on my wishlist.'
      && H.whisper('Two Words', 'x', true) === '' && H.whisper('Ana', '', true) === ''
      && H.sparesOf('serration', [{ id: 'k', name: 'Kai', data: mine }]).map(x => x.name + x.n).join() === 'Kai1';
  });

  T('help trades: a friend\'s part as it came is cleaned; the wishlist and tradeables kinds check their fields', () => {
    const c = H.clean({ items: [{ item: 'A', n: 2 }, { item: 'a', n: 1 }, { item: '', n: 1 }, { item: 'B', n: 'x', rank: 99 }, 5], updated: 3 });
    const ok = E.readContent(E.contentBytes('tradeables', { items: [{ item: 'A', n: 1 }], updated: 1, extra: 1 })), bad = E.readContent(E.contentBytes('wishlist', { items: 'x', updated: 1 }));
    return c.items.length === 2 && c.items[0].n === 3 && c.items[1].n === 1 && c.items[1].rank === 30 && H.clean({}) === null && H.clean(null) === null
      && ok.ok && ok.known && !('extra' in ok.data) && !bad.ok;
  });

  T('social: what friends write in squads, goals and lists is shown without characters that turn the reading direction', () => {
    const W = window, NOW = 1766000000000, bad = 'Mot\u202e\u2066x\u200f', turn = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
    const all = [W.PantheonSquads.clean({ id: 'a', what: bad, slots: 1, at: NOW, state: 'open', note: bad, joined: [{ tag: 'x', name: bad }] }), W.PantheonHelpGoals.clean({ goals: [{ item: bad, n: 1, missing: [{ part: bad, n: 1 }] }] }),
      W.PantheonHelpRelics.clean({ owned: [], needs: [bad] }), W.PantheonHelpTrades.clean({ items: [{ item: bad, n: 1 }] }), W.PantheonAccountShare.cleanName(bad), W.PantheonThreads.clean({ comments: [{ id: 'c', from: 'A'.repeat(43), name: 'A\u200bna', text: 'x', at: 5 }] }, NOW).comments[0].name];
    return all.every(x => x && !turn.test(JSON.stringify(x))) && all[0].what.startsWith('Mot') && all[5] === 'Ana';
  });
})(window.PantheonTest);
