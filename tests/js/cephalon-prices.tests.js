// Tests for the assistant's trade prices (roadmap 59, A11): the get_prices lookup over made-up prices and made-up
// spare parts (app/js/engine/cephalon-tools.js), the copy the page hands it (app/js/cephalon.js, cephalonPrices), and a
// whole question with a made-up model in place of the local AI. No real account, no real prices, nothing is asked.
'use strict';

(function (T) {
  const C = window.PantheonCephalonTools, HOUR = 3600000, NOW = Date.UTC(2026, 0, 10, 12, 0, 0);
  const said = r => (r.inWords || []).join(' ');
  // Made-up items and prices: one from the weekly figures, one from the daily list, one nobody trades, one old.
  const ctx = () => ({ has: { account: true }, prices: { off: false, now: NOW,
    asked: { 'Madeup Prime Barrel': { median: 25.5, low: 20, high: 30, volume: 40, days: 7, fetchedAt: NOW - 30 * 60000 },
      'Madeup Prime Neuroptics Blueprint': { median: 12, low: 12, high: 12, volume: 300, days: 1, from: 'daily', fetchedAt: NOW - 2 * HOUR },
      'Madeup Prime Stock': null,
      'Oldie Prime Receiver': { median: 8, low: 6, high: 9, volume: 5, days: 7, fetchedAt: NOW - 30 * HOUR } },
    spare: [{ name: 'Madeup Prime Barrel', count: 3, free: 2, ducats: 45 }, { name: 'Madeup Prime Neuroptics Blueprint', count: 1, free: 1, ducats: 15 },
      { name: 'Madeup Prime Stock', count: 1, free: 1, ducats: 25 }, { name: 'Oldie Prime Receiver', count: 4, free: 4, ducats: 15 }, { name: 'Unasked Prime Grip', count: 1, free: 1, ducats: 15 }] } });

  T('prices: an item\'s price says where it came from and how old it is, with what the spare ones are worth together', () => {
    const r = C.run('get_prices', { name: 'madeup prime barrel' }, ctx()), w = said(r);
    const d = said(C.run('get_prices', { name: 'Madeup Prime Neuroptics' }, ctx()));   // " Blueprint" left off
    return r.found && r.price.each === 25.5 && !r.price.old && /Madeup Prime Barrel sells for about 25\.5 platinum each \(20 platinum to 30 platinum, 40 sold\)/.test(w)
      && /from warframe\.market \(trades over the last 7 days\), read 30 minutes ago\./.test(w) && /You have 2 spare, worth about 51 platinum together, or 90 ducats\./.test(w)
      && /12 platinum each, from warframe\.market's daily list \(yesterday's average, published by WFCD\), read 2 hours ago\./.test(d);
  });

  T('prices: a price older than six hours is said to be out of date; one not asked, or nobody trades, is said to be missing (never made up)', () => {
    const old = C.run('get_prices', { name: 'Oldie Prime Receiver' }, ctx()), none = C.run('get_prices', { name: 'Unasked Prime Grip' }, ctx()), dead = C.run('get_prices', { name: 'Madeup Prime Stock' }, ctx());
    const stranger = C.run('get_prices', { name: 'Nothing Like It' }, ctx());
    return old.price.old && /read 30 hours ago, so it may be out of date/.test(said(old))
      && none.found === false && /no price for "Unasked Prime Grip": it was not asked on this visit\. Prices are asked only when you press "Get prices"/.test(said(none)) && /You have 1 spare\./.test(said(none))
      && dead.found && dead.price === null && /Nobody has traded Madeup Prime Stock on warframe\.market lately/.test(said(dead))
      && stranger.found === false && !/\d/.test(said(stranger));
  });

  T('prices: the spare parts are summed and ranked by Pantheon, the dearest first, with the sources, the oldest price and what has no price', () => {
    const r = C.run('get_prices', {}, ctx()), w = said(r);
    return r.found && r.spare === 5 && r.priced === 3 && r.unasked === 1 && r.untraded === 1 && r.total === 51 + 12 + 32
      && r.top.map(x => x.name).join() === 'Madeup Prime Barrel,Oldie Prime Receiver,Madeup Prime Neuroptics Blueprint'
      && /You have 5 kinds of spare Prime part/.test(w) && /The 3 with a price are worth about 95 platinum together\./.test(w)
      && /Worth the most: Madeup Prime Barrel x2 \(51 platinum, 25\.5 platinum each\); Oldie Prime Receiver x4 \(32 platinum, 8 platinum each\); Madeup Prime Neuroptics Blueprint \(12 platinum\)\./.test(w)
      && /from warframe\.market's daily list .* and warframe\.market's trades over the last week\./.test(w) && /The oldest of them was read 30 hours ago, so it may be out of date\./.test(w)
      && /1 of these prices are older than six hours/.test(w) && /1 has no price yet\./.test(w) && /1 is not traded on warframe\.market lately, so it has no price: Madeup Prime Stock\./.test(w);
  });

  T('prices: with prices switched off, none asked, no spare list or no spare parts, it says so and gives no number', () => {
    const off = C.run('get_prices', {}, { prices: { off: true, asked: {}, spare: [] } }), nothing = C.run('get_prices', { name: 'X Prime Barrel' }, {});
    const notListed = C.run('get_prices', {}, { prices: { now: NOW, asked: {}, spare: null } }), noSpare = C.run('get_prices', {}, { prices: { now: NOW, asked: {}, spare: [] } });
    const fresh = C.run('get_prices', {}, { prices: { now: NOW, asked: {}, spare: [{ name: 'Unasked Prime Grip', count: 1, free: 1 }] } });
    return off.found === false && /switched off in Settings/.test(said(off)) && nothing.found === false && /Pantheon holds no trade prices/.test(said(nothing))
      && /open the Seshat page's Selling tab/.test(said(notListed)) && /You have no spare Prime parts/.test(said(noSpare))
      && /None of them has a price yet\./.test(said(fresh)) && /1 has no price yet\. Prices are asked only when you press "Get prices"/.test(said(fresh)) && !/platinum/.test(said(fresh));
  });

  T('prices: the page hands the lookup copies of Seshat\'s prices and spare parts, and the trade-prices setting', () => {
    if (typeof cephalonPrices !== 'function') return false;
    const had = {}, set = { seshatPrices: { 'A Prime Barrel': { median: 5, fetchedAt: 1 } }, seshatSpareNow: [{ name: 'A Prime Barrel', count: 1, free: 1, ducats: 15 }], userSettings: { marketPrices: 'on' } };
    for (const k of Object.keys(set)) { had[k] = Object.prototype.hasOwnProperty.call(window, k) ? { v: window[k] } : null; window[k] = set[k]; }
    try {
      const p = cephalonPrices(NOW);
      p.asked['A Prime Barrel'].median = 99;   // a copy of the map: the price object itself is shared, the map is not
      window.userSettings = { marketPrices: 'off' };
      const off = cephalonPrices(NOW);
      window.seshatSpareNow = null;
      const none = cephalonPrices(NOW);
      return p.now === NOW && p.spare.length === 1 && p.spare[0] !== set.seshatSpareNow[0] && p.asked !== set.seshatPrices && off.off === true && none.spare === null;
    } finally { for (const k of Object.keys(set)) { if (had[k]) window[k] = had[k].v; else delete window[k]; } }
  });

  // A made-up model: each turn gives the next scripted message. Nothing reaches the helper or the local AI. The
  // questions go one after another (the tests run side by side, and the made-up model stands in for one global).
  let queue = Promise.resolve();
  function askWith(script, question, context) { const go = queue.then(() => askOne(script, question, context)); queue = go.catch(() => {}); return go; }
  async function askOne(script, question, context) {
    const was = window.cephalonTurn, sent = [];
    let i = 0;
    window.cephalonTurn = async (messages, tools) => { sent.push({ messages: messages.slice(), tools }); return { message: script[Math.min(i++, script.length - 1)], seconds: 0.1, model: 'made-up-model' }; };
    try { return { r: await cephalonAsk(question, context, null, null, null), sent }; } finally { window.cephalonTurn = was; }
  }
  const call = (name, args) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args || {} } }] });

  T('prices, with a made-up model: "what are my spare parts worth?" is answered from get_prices, and the numbers in the answer are Pantheon\'s', async () => {
    if (typeof cephalonAsk !== 'function') return false;
    const { r, sent } = await askWith([call('get_prices'), { role: 'assistant', content: 'Your spare parts with a price are worth about 95 platinum together; Madeup Prime Barrel x2 is worth the most (51 platinum).' }],
      'What are my spare parts worth?', ctx());
    const told = sent[1].messages.find(m => m.role === 'tool');
    return r.results.length === 1 && r.results[0].name === 'get_prices' && r.check.warning === '' && r.check.looseNumbers.length === 0
      && sent[0].tools.some(t => t.function.name === 'get_prices') && told && /95 platinum/.test(told.content) && /warframe\.market/.test(told.content);
  });

  T('prices, with a made-up model: a price the model supplies itself is flagged, and one Pantheon does not hold is said to be missing', async () => {
    if (typeof cephalonAsk !== 'function') return false;
    const made = await askWith([call('get_prices', { name: 'Unasked Prime Grip' }), { role: 'assistant', content: 'Unasked Prime Grip is worth about 35 platinum.' }], 'What is Unasked Prime Grip worth?', ctx());
    const honest = await askWith([call('get_prices', { name: 'Unasked Prime Grip' }), { role: 'assistant', content: 'Pantheon has no price for Unasked Prime Grip yet: press "Get prices" on the Seshat page.' }], 'What is Unasked Prime Grip worth?', ctx());
    return made.r.check.looseNumbers.join() === '35' && /the number 35 is not in what Pantheon looked up/.test(made.r.check.warning)
      && honest.r.check.warning === '' && honest.r.results[0].result.found === false;
  });
})(window.PantheonTest);
