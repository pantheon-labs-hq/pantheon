// Tests for reading a vendor's prices from its confirm panel (app/js/engine/vendor-read.js; 2026-12-22), over made-up
// OCR lines and made-up names only: the panel is found by its own words; each currency's cost is kept and the owned
// count dropped; item and currency names are matched against the names given; anything unclear is marked uncertain,
// never guessed.
'use strict';

(function (T) {
  const V = window.PantheonVendorRead;
  const ctx = { items: ['Madeup Forma', 'Madeup Shard', 'Madeup Cache', 'Madeup Booster'], currencies: ['Madeup Fluid', 'Madeup Core', 'Madeup Signet'] };
  const L = (y, text, x) => ({ x: x || 100, y, w: 300, h: 22, text });
  const panel = more => [L(40, 'CONFIRM PURCHASE'), L(90, 'Madeup Shard'), L(150, 'Purchase for:'), ...more, L(400, 'CONFIRM'), L(400, 'CANCEL', 300)];

  T('vendor read: the confirm panel\'s item and each currency\'s cost; the owned count is dropped and never returned', () => {
    const r = V.parse(panel([L(190, '1,234/64 Madeup Fluid'), L(230, '987,654/38,706 Chips')]), ctx);
    const all = JSON.stringify(r);
    return r.found && !r.uncertain && r.item.name === 'Madeup Shard' && r.item.qty === 1 && r.costs.length === 2 &&
      r.costs[0].amount === 64 && r.costs[0].currency === 'Madeup Fluid' && r.costs[1].amount === 38706 && r.costs[1].currency === 'Chips' &&
      !/1234|1,234|987654|987,654/.test(all);
  });

  T('vendor read: a cost split by OCR into two pieces on one row is put back together; the first cost on the "Purchase for" row itself is read', () => {
    const r = V.parse([L(40, 'CONFIRM PURCHASE'), L(90, '5 x Madeup Cache'), L(150, 'Purchase for: 12/90 Madeup Signet'), L(190, '3/20', 100), L(191, 'Madeup Core', 160), L(260, 'CONFIRM'), L(260, 'CANCEL', 300)], ctx);
    return r.found && r.item.name === 'Madeup Cache' && r.item.qty === 5 && r.costs.length === 2 && r.costs[0].amount === 90 && r.costs[0].currency === 'Madeup Signet' &&
      r.costs[1].amount === 20 && r.costs[1].currency === 'Madeup Core' && !r.uncertain;
  });

  T('vendor read: unclear reads are uncertain, never guessed: an unknown currency is null, a mended digit, a cost without the owned part, an unknown item', () => {
    const a = V.parse(panel([L(190, '5/40 Wobbly Thing')]), ctx);
    const b = V.parse(panel([L(190, '5/4O Madeup Fluid')]), ctx);
    const c = V.parse(panel([L(190, '40 Madeup Fluid')]), ctx);
    const d = V.parse([L(40, 'CONFIRM PURCHASE'), L(90, 'Something Else Entirely'), L(150, 'Purchase for:'), L(190, '5/40 Madeup Fluid')], ctx);
    return a.uncertain && a.costs[0].currency === null && a.costs[0].amount === 40 && /currency not recognised/.test(a.costs[0].why.join()) &&
      b.uncertain && b.costs[0].amount === 40 && /mended/.test(b.costs[0].why.join()) &&
      c.uncertain && c.costs[0].amount === 40 && /told apart/.test(c.costs[0].why.join()) &&
      d.uncertain && d.item === null && d.flags.indexOf('item not recognised') >= 0 && !d.costs[0].uncertain;
  });

  T('vendor read: a pack the game data has no name for is known by its title, also with OCR\'s capitals; a look-alike is told apart, and without any names nothing is sure', () => {
    const names = { items: ctx.items.concat(['Omni Forma', 'Forma', 'Umbra Forma']), currencies: ctx.currencies };
    const read = (title, c) => V.parse([L(40, 'CONFIRM PURCHASE'), L(90, title), L(150, 'Purchase for:'), L(190, '500/150 Platinum'), L(400, 'CONFIRM'), L(400, 'CANCEL', 300)], c || names);
    const got = [['Omni Forma Bundle'], ['Forma Bundle'], ['Void Surplus'], ['6 x Relic PaCk'], ['Omni Forma']].map(a => { const r = read(...a); return r.item.name + '/' + r.item.qty + (r.uncertain ? '?' : ''); }).join();
    const none = read('Void Surplus', {});
    return (got === 'Omni Forma Bundle/1,Forma Bundle/1,Void Surplus/1,Relic Pack/6,Omni Forma/1' && none.uncertain) || got;
  });

  T('vendor read: no panel words, no reading: the ware list or the details panel (which shows no costs) gives found false', () => {
    const list = V.parse([L(40, 'NATAHGASA'), L(90, 'Madeup Shard'), L(130, 'Wares refresh in 1d 23h'), L(170, 'PURCHASE')], ctx);
    const none = V.parse([], ctx), junk = V.parse(null, null);
    return !list.found && list.costs.length === 0 && list.item === null && !none.found && !junk.found;
  });

  T('vendor read: numbers: thousands with a comma, a dot or a space; a bad separator or nothing is no number', () => {
    const n = t => { const x = V.number(t); return x ? x.n : null; };
    return n('38,706') === 38706 && n('38.706') === 38706 && n('38 706') === 38706 && n('1,000,000') === 1000000 && n('214') === 214 &&
      n('3,87') === null && n('') === null && n('abc') === null && n('0') === null && V.number('2l4').mended === true && n('2l4') === 214;
  });

  T('vendor read: the week is its Monday 00:00 UTC (the weekly reset)', () => {
    const at = s => Date.parse(s);
    return V.weekOf(at('2026-12-21T00:00:00Z')) === '2026-12-21' && V.weekOf(at('2026-12-20T23:59:59Z')) === '2026-12-14' &&
      V.weekOf(at('2026-12-27T23:00:00Z')) === '2026-12-21' && V.weekOf(at('2026-12-22T10:00:00Z')) === '2026-12-21';
  });

  T('vendor read: the names to match come from the game\'s exports: resources are currencies and items, the rest items only, each once', () => {
    const p = V.prepare({ resources: JSON.stringify({ ExportResources: [{ name: 'Madeup Fluid' }, { name: 'Madeup Fluid' }, { name: '' }] }),
      others: [JSON.stringify({ ExportWeapons: [{ name: 'Madeup Gun' }] }), 'not json'] });
    return p.currencies.join() === 'Madeup Fluid' && p.items.sort().join() === 'Madeup Fluid,Madeup Gun';
  });
  T('vendor read: a currency read without its number (OCR drops "987,654/38,706" whole) is no cost: the reading is uncertain and the row is given back to be looked at again; with the number read anew it parses', () => {
    const lines = panel([L(190, '1,234/64 Madeup Fluid'), L(230, 'Chips', 210)]);
    const r = V.parse(lines, ctx);
    const again = V.parse(lines.concat([L(230, '987,654/38,706', 100)]), ctx);
    return r.found && r.uncertain && r.costs.length === 1 && r.missing.length === 1 && r.missing[0].currency === 'Chips' && r.missing[0].x === 210 && r.missing[0].y === 230 &&
      /Chips was not read/.test(r.flags.join()) && !again.uncertain && again.missing.length === 0 && again.costs[1].amount === 38706 && again.costs[1].currency === 'Chips';
  });
  T('vendor read: only the confirm panel itself makes the reader look fast; a hub\'s text with shop words in it (chat, signs, a currency with a number) does not', () => {
    const list = V.parse([L(60, 'MADEUP VENDOR'), L(120, 'Madeup Shard'), L(180, 'Offerings refresh in 1d 23h')], ctx);
    const chat = V.parse([L(60, 'Madeup Player: wts Madeup Shard 64 Madeup Fluid'), L(120, 'Stock up! Wares inside'), L(180, '120 Platinum owned')], ctx);
    return !list.shop && !chat.shop && !chat.found && V.parse(panel([L(190, '1,234/64 Madeup Fluid')]), ctx).shop;
  });
  // (2026-12-23) The left-anchored panel (the owner's screenshots, relayed by the lead; made-up names and numbers here).
  const ctx2 = { items: ['Madeup Lamp', 'Madeup Amber Shard', 'Madeup Frame', 'Madeup Gun'], currencies: ['Madeup Obol', 'Madeup Stone', 'Madeup Capillary'] };
  T('vendor read, left panel: a quantity panel with a standing box and "Capacity cost" above it: only the lines after "Obtain the following items:" are costs; the owned counts dropped', () => {
    const r = V.parse([L(20, 'Madeup Rank Title'), L(50, '12,345/99,000'), L(100, 'Madeup Lamp'), L(130, 'A made-up light.'), L(170, 'Capacity cost: 5'),
      L(200, 'CONFIRM QUANTITY'), L(240, '<  1  >'), L(280, 'Obtain the following items:'), L(310, '123/12 Madeup Obol'), L(340, '45/15 Madeup Stone'), L(400, 'CONFIRM'), L(400, 'CANCEL', 300)], ctx2);
    const all = JSON.stringify(r);
    return r.found && !r.uncertain && r.header === 'confirm quantity' && r.item.name === 'Madeup Lamp' && r.item.qty === 1 && r.costs.length === 2 &&
      r.costs[0].amount === 12 && r.costs[0].currency === 'Madeup Obol' && r.costs[1].amount === 15 && r.costs[1].currency === 'Madeup Stone' &&
      !/12345|99000|123\b|"45"|: ?5[,}]/.test(all.replace(/"amount":1[25]/g, ''));
  });
  T('vendor read, left panel: a cost with only an icon is the standing when the standing box is there, else its currency is not read; OWNED dropped, PER CUSTOMER kept as the limit', () => {
    const lines = more => [L(100, 'Madeup Amber Shard', 130), L(130, '3 OWNED', 130), L(160, '1 PER CUSTOMER', 130), L(200, 'A made-up shard.'),
      L(240, 'CONFIRM PU\u00c9CHASE'), L(280, 'Obtaih the following items:'), L(310, ' 30,000'), L(360, 'CONFIRM'), L(360, 'CANCEL', 300)].concat(more);
    const a = V.parse(lines([L(20, 'Madeup Rank Title'), L(50, '1,000/5,000')]), ctx2), b = V.parse(lines([]), ctx2);
    return a.found && a.limit === 1 && a.costs.length === 1 && a.costs[0].amount === 30000 && a.costs[0].currency === 'Standing' && !a.uncertain &&
      b.found && b.costs[0].amount === 30000 && b.costs[0].currency === null && b.uncertain && /currency not read/.test(b.costs[0].why.join()) &&
      !/"3"|OWNED/.test(JSON.stringify(a));
  });
  T('vendor read, left panel: item details with a stat table, then "Purchase for:" and a PURCHASE button: the table\'s numbers are no price', () => {
    const r = V.parse([L(10, 'Madeup Frame'), L(30, '1 OWNED'), L(30, 'MASTERED', 200), L(60, 'Health'), L(60, '370', 300), L(80, 'Armor'), L(80, '260', 300),
      L(200, 'CONFIRM QUANTITY'), L(240, '1'), L(280, 'Purchase for:'), L(310, '40/270 Madeup Capillary'), L(360, 'PURCHASE'), L(360, 'CANCEL', 300)], ctx2);
    return r.found && !r.uncertain && r.costs.length === 1 && r.costs[0].amount === 270 && r.costs[0].currency === 'Madeup Capillary' && r.item.name === 'Madeup Frame';
  });
  T('vendor read, left panel: traps above the header ("Purchased weapon requires ...", "14 REQUIRED") are not the panel\'s lines; a quantity of 2 makes it uncertain', () => {
    const base = q => [L(10, 'Madeup Gun'), L(40, 'Purchased weapon requires completion of the Madeup Quest'), L(70, '14 REQUIRED'),
      L(200, 'CONFIRM QUANTITY'), L(240, '<  ' + q + '  >'), L(280, 'Purchase for:'), L(310, '40/360 Madeup Capillary'), L(360, 'PURCHASE'), L(360, 'CANCEL', 300)];
    const trap = V.parse([L(10, 'Madeup Gun'), L(40, 'Purchased weapon requires completion of the Madeup Quest'), L(70, '14 REQUIRED')], ctx2);
    const one = V.parse(base(1), ctx2), two = V.parse(base(2), ctx2);
    return !trap.found && one.found && !one.uncertain && one.costs[0].amount === 360 && two.uncertain && two.item.qty === 2 && /quantity 2/.test(two.flags.join());
  });
  T('vendor read: the log\'s item name is taken for certain and the screen confirms it; a panel with no price says so', () => {
    const r = V.parse([L(10, 'Something Unreadable'), L(200, 'CONFIRM PURCHASE'), L(280, 'Purchase for:'), L(310, '40/360 Madeup Capillary'), L(360, 'CANCEL', 300)], { items: ctx2.items, currencies: ctx2.currencies, logItem: 'Madeup Gun' });
    const none = V.parse([L(10, 'Madeup Gun'), L(200, 'CONFIRM PURCHASE'), L(240, '2 items required'), L(360, 'CANCEL', 300)], ctx2);
    return r.item.name === 'Madeup Gun' && r.item.from === 'log' && !r.uncertain && none.found && none.noPrice && /price line not recognised/.test(none.flags.join());
  });
  // (2026-12-23, the lead: a partial price was called sure on his panel) Made-up rows at his panel's spacing (row 22 px:
  // lead to first cost 42, cost to cost 36, last cost to the buttons 78).
  const left = (costs, extra) => [L(10, 'Madeup Lamp'), L(300, 'CONFIRM PURCHASE'), L(342, 'Obtain the following items:')].concat(costs, [L(498 + (extra || 0), 'CONFIRM'), L(498 + (extra || 0), 'CANCEL', 300)]);
  const lctx = { items: ctx2.items, currencies: ctx2.currencies, panel: 'left' };
  T('vendor read: sure only when every cost row was read: a row OCR dropped whole (a gap), a row that gave no cost, or no buttons read make it unsure', () => {
    const full = V.parse(left([L(384, '123/12 Madeup Obol'), L(420, '45/15 Madeup Stone')]), lctx);
    const firstGone = V.parse(left([L(420, '45/15 Madeup Stone')]), lctx);
    const lastGone = V.parse(left([L(384, '123/12 Madeup Obol')], 0), lctx);
    const garbled = V.parse(left([L(384, '123/12 Madeup Obol'), L(420, 'zq#45/1S Madup Stn')]), lctx);
    const noButtons = V.parse([L(10, 'Madeup Lamp'), L(300, 'CONFIRM PURCHASE'), L(342, 'Obtain the following items:'), L(384, '123/12 Madeup Obol')], lctx);
    return full.complete && !full.uncertain && !firstGone.complete && firstGone.uncertain && /gap/.test(firstGone.flags.join()) &&
      !lastGone.complete && lastGone.uncertain && !garbled.complete && garbled.uncertain && noButtons.uncertain && /buttons were not read/.test(noButtons.flags.join());
  });
  T('vendor read: a cost row left out whole, or garbled, says where it should stand (gaps), for a closer look at that row alone; a panel with every row read says none', () => {
    const near = (r, y) => r.gaps.length === 1 && Math.abs(r.gaps[0].y - y) <= 6 && r.gaps[0].h === 22;
    const full = V.parse(left([L(384, '9,999,999/5,000 Chips'), L(420, '45/15 Madeup Stone')]), lctx);
    return near(V.parse(left([L(420, '45/15 Madeup Stone')]), lctx), 384) && near(V.parse(left([L(384, '123/12 Madeup Obol')]), lctx), 420) &&
      near(V.parse(left([L(384, '123/12 Madeup Obol'), L(420, 'zq#45/1S Madup Stn')]), lctx), 420) && !full.gaps.length && full.complete && full.costs[0].amount === 5000;
  });
  T('vendor read: Standing\'s icon read as a letter before the price or the standing held ("B 30,000") is left out, and two looks must agree; a letter that may be a digit is not', () => {
    const shot = (held, price) => V.parse([L(10, held), L(60, 'Madeup Lamp'), L(300, 'CONFIRM PURCHASE'), L(342, 'Obtain the following items:'), L(369, price), L(415, 'CONFIRM'), L(415, 'CANCEL', 300)], lctx);
    const say = r => r.costs.map(c => c.amount + ' ' + c.currency).join() + (r.uncertain ? ' unsure' : ' sure');
    const one = say(shot('1,234/30,000', 'B 30,000')), three = say(V.merge([shot('1,234/30,000', 'B 30,000'), shot('g 1,234/30,000', 'g 30,000'), shot('B 1,234n30,000', 'B 30,000')]));
    // (as on the real panel: the syndicate's rank on the same row, and the row in pieces)
    const ranked = (icon, price) => V.parse([L(10, '5', 154), L(10, icon + '1,234', 222), L(10, '/ 30,000', 308), L(60, 'Madeup Lamp'), L(300, 'CONFIRM PURCHASE'), L(342, 'Obtain the following items:'), L(369, price), L(415, 'CONFIRM'), L(415, 'CANCEL', 300)], lctx);
    const rank = ['', 'g ', 'B '].map(i => say(ranked(i, 'B 30,000'))).concat(say(V.merge(['', 'g ', 'g ', 'B '].map(i => ranked(i, 'B 30,000'))))).join();
    const digit = say(shot('1,234/50,000', 'l 50,000')), few = shot('1,234/50,000', 'B 500'), apart = say(V.merge([shot('1,234/30,000', 'B 30,000'), shot('1,234/30,000', 'B 80,000')]));
    const got = [one, three, digit].join('|');
    return got === '30000 Standing unsure|30000 Standing sure| unsure' && rank === '30000 Standing unsure,30000 Standing unsure,30000 Standing unsure,30000 Standing sure' && few.uncertain && / unsure$/.test(apart);
  });
  T('vendor read: the only cost row left out whole: its place is told by the space down to the buttons, near or wide; read there alone, an icon\'s number is Standing', () => {
    const top = [L(10, '1,234/30,000'), L(60, 'Madeup Lamp'), L(300, 'CONFIRM PURCHASE'), L(342, 'Obtain the following items:')];
    const shot = (end, more) => V.parse(top.concat(more || [], [L(end, 'CONFIRM'), L(end, 'CANCEL', 300)]), lctx);
    const near = shot(342 + 73), wide = shot(342 + 119), two = shot(342 + 156), none = shot(342 + 44), full = shot(342 + 73, [L(369, '30,000')]);
    const at = r => r.gaps.map(g => Math.round(g.y - 342)).join();
    const g = [at(near), at(wide), at(two), at(none), at(full)].join('|');
    return g === '27|44|42,79||' && near.uncertain && near.noPrice && full.complete && full.costs.length === 1 && full.costs[0].amount === 30000 && full.costs[0].currency === 'Standing';
  });
  T('vendor read: the currency\'s icon read as a sign or a letter before "owned/cost" is left out, the cost kept', () => {
    const r = V.parse(left([L(384, '\u25c6 123/12 Madeup Obol'), L(420, 'e 45/15 Madeup Stone')]), lctx);
    return r.complete && !r.uncertain && r.costs.length === 2 && r.costs[1].amount === 15 && r.costs[1].currency === 'Madeup Stone';
  });
  T('vendor read: a ware the game data does not name (a booster, a pack) keeps its shown title, marked as text only and unsure', () => {
    const pack = V.parse([L(10, '5 x Madeup Ore')].concat(left([L(384, '40/40 Madeup Obol'), L(420, '200/200 Madeup Stone')]).slice(1)), lctx);
    const boost = V.parse([L(10, '3 Day Madeup Booster')].concat(left([L(384, '40/40 Madeup Obol'), L(420, '200/200 Madeup Stone')]).slice(1)), lctx);
    return pack.item && pack.item.name === 'Madeup Ore' && pack.item.qty === 5 && pack.item.from === 'shown text' && pack.uncertain && pack.complete &&
      boost.item && boost.item.name === '3 Day Madeup Booster' && boost.uncertain;
  });
  T('vendor read: the quantity is only the row under the header, never a stat\'s number further down (a panel with no "Purchase for" read)', () => {
    const r = V.parse([L(10, 'Madeup Arcane'), L(300, 'CONFIRM QUANTITY'), L(342, 'Madeup stat line one'), L(384, 'Madeup stat line two'), L(426, '14'), L(498, 'CONFIRM'), L(498, 'CANCEL', 300)], lctx);
    return r.found && r.noPrice && !/quantity 14/.test(r.flags.join()) && (!r.item || r.item.qty === 1);
  });
  T('vendor read: a garbled "Purchase for:" is still the lead line by its ending; a cost whose slash OCR lost is kept, unsure', () => {
    const rows5 = left([L(384, '40 60 Madeup Capillary')]).map(l => l.text === 'Obtain the following items:' ? L(342, '\u2014P-Xase for:') : l);
    const r = V.parse(rows5, { items: ctx2.items, currencies: ctx2.currencies, panel: 'left', logItem: 'Madeup Gun' });
    return r.found && r.lead === 'purchase for' && r.costs.length === 1 && r.costs[0].amount === 60 && r.costs[0].currency === 'Madeup Capillary' && r.uncertain && /slash/.test(r.costs[0].why.join());
  });
  T('vendor read: H\u00f6llars (also read "Hollars") and Bits are Credits by another name: stored as Credits, the shown name kept; Chips stay Chips', () => {
    const one = (cost) => V.parse(left([L(384, cost)]), lctx);
    const h = one('12,345/2,500 H\u00f6llars'), h2 = one('12,345/2,500 Hollars'), b = one('99/40 Bits'), c = one('50,000/38,706 Chips');
    const ok = (r, amt, shown) => r.costs.length === 1 && r.costs[0].currency === 'Credits' && r.costs[0].amount === amt && r.costs[0].shown === shown;
    return ok(h, 2500, 'H\u00f6llars') && ok(h2, 2500, 'Hollars') && ok(b, 40, 'Bits') && c.costs[0].currency === 'Chips' && !c.costs[0].shown;
  });
  T('vendor read: the price on the lead line itself, "<words> for: <icon> 5,000", standing only (Helamek\'s arcane panel shape); for a quantity n the cost is kept as shown, for n', () => {
    const arc = (leadText, qty, box) => [L(10, 'Madeup Arcane')].concat(box ? [L(40, '12,345/99,000')] : [], [L(300, 'CONFIRM QUANTITY'), L(342, String(qty)), L(384, leadText), L(426, 'CONFIRM'), L(426, 'CANCEL', 300)]);
    const ctx = { items: ['Madeup Arcane'], currencies: ctx2.currencies, panel: 'left' };
    const a = V.parse(arc('Purchase for: \u00a4 5,000', 1, true), ctx);
    const b = V.parse(arc('\u2014P-Xase for: @ 15,000', 3, true), ctx);
    const c = V.parse(arc('Purchase for: 5,000', 1, false), ctx);
    return a.found && a.lead === 'purchase for' && a.costs.length === 1 && a.costs[0].amount === 5000 && a.costs[0].currency === 'Standing' && a.complete && !a.noPrice &&
      b.costs.length === 1 && b.costs[0].amount === 15000 && b.item.qty === 3 && b.uncertain &&
      c.costs.length === 1 && c.costs[0].currency === null && c.uncertain;
  });
  // ---- (2026-12-25) names made ready once, and several looks at one panel ----
  T('vendor read: the names made ready once give the same reading as the plain lists', () => {
    const lines = panel([L(190, '1,234/64 Madeup Fluid'), L(230, '12/3O Madeup Cor', 100)]);
    return JSON.stringify(V.parse(lines, V.ready(ctx))) === JSON.stringify(V.parse(lines, ctx));
  });
  T('closest: an index gives the plain list\'s answer, and names another as near as the best', () => {
    const S = window.PantheonScreenRead, names = ['Madeup Left Glove', 'Madeup Right Glove', 'Madeup Lamp', 'Madeup Damp'], ix = S.index(names);
    const same = ['madeup left glov', 'Madeup Lamp', 'Madeup Wamp', 'nothing like it', ''].every(t => { const a = S.closest(t, names, 0.8), b = S.closest(t, ix, 0.8); return (a ? a.name + a.conf : '') === (b ? b.name + b.conf : ''); });
    return same && S.closest('Madeup Wamp', ix, 0.8).rival === 'Madeup Damp' && S.closest('Madeup Lamp', ix, 0.8).rival === null;
  });
  T('vendor read: a title on two lines is one ware, also when its second line alone is another ware', () => {
    const c = { items: ['Tauforged Madeup Shard', 'Madeup Shard'], currencies: ['Madeup Fluid'] };
    const r = V.parse([L(20, 'Tauforged'), L(50, 'Madeup Shard'), L(120, 'CONFIRM PURCHASE'), L(160, 'Purchase for:'), L(200, '1/64 Madeup Fluid'), L(270, 'CONFIRM'), L(270, 'CANCEL', 300)], c);
    return r.item.name === 'Tauforged Madeup Shard' && !r.uncertain;
  });
  const look = rows => V.parse(panel(rows), ctx);
  T('vendor read, looks: a cost one look missed is filled by the next, and the reading is then sure', () => {
    const a = look([L(190, '1,234/64 Madeup Fluid'), L(230, 'Chips', 210)]), b = look([L(190, '1,234/64 Madeup Fluid'), L(230, '9,876/38,706 Chips')]), m = V.merge([a, b]);
    return a.uncertain && !m.uncertain && m.complete && m.looks === 2 && m.costs.map(c => c.amount + c.currency).join() === '64Madeup Fluid,38706Chips' && m.missing.length === 0;
  });
  T('vendor read, looks: two different amounts are never called sure; a third look settles it', () => {
    const a = look([L(190, '1/64 Madeup Fluid')]), b = look([L(190, '1/84 Madeup Fluid')]), two = V.merge([a, b]), three = V.merge([a, b, look([L(190, '1/64 Madeup Fluid')])]);
    return two.uncertain && /different amounts/.test(two.costs[0].why.join()) && V.more([a, b]) && !three.uncertain && three.costs[0].amount === 64 && !V.more([a, b, three]);
  });
  T('vendor read, looks: a sure first look is still checked once; no panel is not looked at again; never more than four looks', () => {
    const a = look([L(190, '1/64 Madeup Fluid')]), bad = look([L(190, '5/40 Wobbly Thing')]), none = V.parse([], ctx);
    return V.more([a]) && !V.more([a, look([L(190, '1/64 Madeup Fluid')])]) && !V.more([none]) && V.more([bad, bad, bad]) && !V.more([bad, bad, bad, bad]);
  });
  T('vendor read, looks: a cost row no whole look saw leaves the reading unsure', () => {
    const cut = [L(40, 'CONFIRM PURCHASE'), L(90, 'Madeup Shard'), L(150, 'Purchase for:'), L(190, '1/64 Madeup Fluid')], m = V.merge([V.parse(cut, ctx), V.parse(cut, ctx)]);
    return m.uncertain && !m.complete && m.costs.length === 1;
  });
  // (2026-12-25, the owner's panels at Baro Ki'Teer, amounts made up) The whole price on one line, icons for currencies.
  const baro = (price, above) => V.parse([L(20, 'Madeup Shard')].concat(above || [], [L(400, 'CONFIRM PURCHASE'), L(440, price), L(480, 'PURCHASE'), L(480, 'CANCEL', 300)]), Object.assign({ panel: 'left' }, ctx));
  T('vendor read: a price on one line with icons gives each amount, no currency, never sure by itself; a description is no price', () => {
    const got = ['Purchase for 220,000 + 300?', 'Purchase for @ 220,000 + G 3007', 'Purchase for 0 220,000 300?', 'Purchase for 50,000?', 'Purchased gear is kept for 3 days'].map(t => { const r = baro(t); return r.costs.map(c => c.amount + (c.currency || '') + (c.until ? '' : '!')).join('+') + (r.uncertain ? '' : ' sure'); });
    return got.join() === '220000+300,220000+3007!,220000+300,50000,' || got;
  });
  T('vendor read, looks: a one-line price\'s amounts are matched by their place', () => {
    const m = V.merge([baro('Purchase for 220,000 + 3007'), baro('Purchase for 220,000 + 300?'), baro('Purchase for 220,000 + 300?')]);
    return (m.costs.map(c => c.amount).join() === '220000,300' && m.complete && m.uncertain) || JSON.stringify(m.costs);
  });
  T('vendor read: what a sealed box may hold is not the ware', () => {
    const r = V.parse([L(20, 'Madeup Surplus'), L(60, 'POSSIBLE REWARDS'), L(100, '2x Madeup Shard'), L(400, 'CONFIRM PURCHASE'), L(440, 'Purchase for 50,000?'), L(480, 'PURCHASE'), L(480, 'CANCEL', 300)], ctx);
    return (r.item.name === 'Madeup Surplus' && r.item.from === 'shown text') || JSON.stringify(r.item);
  });
  // (2026-12-25, a real visit) Two costs each read twice, never in one look: whole together. H is the lead line's height.
  T('vendor read, looks: costs read in different looks count together, each read twice, when their places leave no gap; a third place, a gap or a cost read once keeps it unsure', () => {
    const left = Object.assign({ panel: 'left' }, ctx), H = 22, at = k => 160 + k * H;
    const shot = rows => V.parse([L(60, 'Madeup Shard'), L(120, 'CONFIRM PURCHASE')].concat([L(160, 'Purchase for:')], rows.map(r => L(at(r[0]), r[1])), [L(at(rows.end || 7.1), 'CONFIRM'), L(at(rows.end || 7.1), 'CANCEL', 300)]).map(l => Object.assign(l, { h: H })), left);
    const A = [1.9, '1/64 Madeup Fluid'], B = [3.6, '9,876/5,000 Chips'], join = l => V.merge(l.map(shot));
    const good = join([[A], [B], [A], [B]]), once = join([[A], [B], [A]]), garbled = join([[A], [B], [A, [5.3, 'wobbly words']], [B]]);
    const three = [[A], [B], [A], [B]]; three.forEach(r => { r.end = 8.8; });
    const sig = r => (r.uncertain ? 'unsure' : 'sure') + r.costs.length;
    const got = [good, once, garbled, join(three)].map(sig).join();
    return got === 'sure2,unsure2,unsure2,unsure2' || got;
  });
  // (2026-12-25, a real panel, amounts made up) OCR put a space inside the cost, after a slash it had read.
  T('vendor read: a space inside a short cost after the slash is read past, unsure until another look agrees; without the slash it stays two numbers', () => {
    const spaced = [L(190, '4,321/1 60 Madeup Fluid'), L(230, '9,876/5,000 Chips')], plain = [L(190, '4,321/160 Madeup Fluid'), L(230, 'Chips', 210)];
    const one = look(spaced), both = V.merge([look(plain), look(spaced)]), bare = look([L(190, '40 60 Madeup Fluid')]);
    const sig = r => (r.uncertain ? 'unsure ' : 'sure ') + r.costs.map(c => c.amount).join('+');
    const got = [one, both, bare].map(sig).join();
    return got === 'unsure 160+5000,sure 160+5000,unsure 60' || got;
  });
  // (2026-12-27, a real panel) A price's comma read as a 1 ("5,000" as "51000"), by one look alone.
  T('vendor read: four digits without a comma are never sure, in a cost row, alone or on one line; a look with the comma settles it', () => {
    const chips = t => look([L(190, '1/64 Madeup Fluid'), L(230, t)]), gone = look([L(190, '1/64 Madeup Fluid'), L(230, 'Chips', 210)]);
    const sig = r => (r.uncertain ? 'unsure ' : 'sure ') + r.costs.map(c => c.amount).join('+');
    const box = [L(60, '12,345 / 132,000')];
    const got = [chips('0/51000 Chips'), V.merge([gone, chips('0/51000 Chips'), gone]), V.merge([chips('0/51000 Chips'), chips('0/5,000 Chips')]), chips('9876/5,000 Chips'),
      V.merge([baro('Purchase for 71500?', box), baro('Purchase for 71500?', box)]), V.merge([baro('Purchase for 7,500?', box), baro('Purchase for 7,500?', box)])].map(sig).join();
    return got === 'unsure 64+51000,unsure 64+51000,sure 64+5000,sure 64+5000,unsure 71500,sure 7500' || got;
  });
  T('vendor read: a sign after the currency\'s name is no part of it', () => {
    const r = look([L(190, '12,345/64 Madeup Fluid _'), L(230, '9,876/5,000 Chips .')]);
    return (!r.uncertain && r.costs.map(c => c.amount + c.currency).join() === '64Madeup Fluid,5000Chips') || JSON.stringify(r.costs);
  });
  // (2026-12-26, a real evening's panels at syndicates, amounts made up) The standing box above the header, as OCR spoils it.
  T('vendor read: one amount beside an icon is standing when the shop shows a standing box, sure once two looks agree; a ware\'s own line is no box', () => {
    const boxes = ['12,345 / 132,000', '5 12,345 / 132,000', '12,345 n 132,000 .', '/1 32,000e', '12,3O5/132,OOO e.'], none = ['Madeup Lamp 1/3', '2 / Madeup'];
    const say = r => r.costs.map(c => c.amount + ' ' + c.currency).join('+') + (r.uncertain ? '' : ' sure');
    const with1 = b => baro('Purchase for 7,500?', [L(60, b)]), pair = V.merge([with1(boxes[0]), with1(boxes[1])]), half = V.merge([with1(boxes[0]), baro('Purchase for 7,500?')]), off = V.merge([with1(boxes[0]), baro('Purchase for 500?', [L(60, boxes[0])])]);
    const got = boxes.map(b => say(with1(b))).concat(none.map(b => say(with1(b))), say(pair), say(half), off.uncertain ? 'unsure' : 'sure');
    return got.join() === [1, 2, 3, 4, 5].map(() => '7500 Standing').concat('7500 null', '7500 null', '7500 Standing sure', '7500 Standing sure', 'unsure').join() || got.join();
  });
  T('vendor read: the ware is not named after the standing box or what stands before it', () => {
    const r = V.parse([L(10, 'GENERAL'), L(30, '5 12,345 / 132,000'), L(70, 'Madeup Shard'), L(400, 'CONFIRM PURCHASE'), L(440, 'Purchase for 7,500?'), L(480, 'PURCHASE'), L(480, 'CANCEL', 300)], Object.assign({ panel: 'left' }, ctx));
    return r.item.name === 'Madeup Shard' || r.item.name;
  });
  T('vendor read: a sign or letter hanging on "for", or a space inside the number, does not lose a one-line price', () => {
    const got = ['Purchase forg 120,000?', "Purchase for' 7,500?", 'Purchase fore 1 50?', 'Purchase format 3'].map(t => baro(t).costs.map(c => c.amount).join('+') || '-');
    return got.join() === '120000,7500,150,-' || got.join();
  });
  T('vendor read: a number\'s first digit set apart is joined, and never sure from such looks alone, nor when another amount was read; a look that read it whole settles it', () => {
    const box = [L(60, '12,345 / 132,000')], say = l => { const m = V.merge(l.map(t => baro(t, box))); return m.costs.map(c => c.amount).join('+') + (m.uncertain ? '' : ' sure'); };
    const cut = 'Purchase for g 1 20,000?', whole = 'Purchase for 120,000?', lost = 'Purchase for 20,000?';
    const got = [say([cut, cut]), say([cut, whole]), say([whole, cut]), say([lost, cut]), say([lost, lost, cut]), say(['Purchase for 1 220,000?', 'Purchase for 1 220,000?']), baro('Purchase for 1 50,000 + 375?').costs.map(c => c.amount).join('+')];
    return got.join() === '120000,120000 sure,120000 sure,20000,20000,220000,150000+375' || got.join();
  });
  // (2026-12-26) The icon before a number, as the picture has it (Get-PantheonVendorPriceIcons); sizes from real panels.
  T('vendor read: the icon before a one-line price names its currency, sure once two looks agree; a gap too wide for no digit, another icon or no end keeps it unsure', () => {
    const I = (kind, gap, more) => Object.assign({ kind, gap, extra: false, lone: false, apart: 0 }, more);
    const look = (text, icons, above) => V.parse([L(20, 'Madeup Shard')].concat(above || [], [L(400, 'CONFIRM PURCHASE'), Object.assign(L(440, text), { icons }), L(480, 'PURCHASE'), L(480, 'CANCEL', 300)]), Object.assign({ panel: 'left' }, ctx));
    const say = looks => { const m = V.merge(looks.map(a => look.apply(null, a))); return m.costs.map(c => c.amount + ' ' + (c.currency || '?')).join('+') + (m.uncertain ? '' : ' sure'); };
    const box = [L(60, '12,345 / 132,000')], cr = I('Credits', 0.105), du = I('Ducats', 0.11), st = I('Standing', 0.145), pl = I('Platinum', 0.1, { lone: true, apart: 0.06 });
    const two = a => say([a, a]);
    const got = [
      two(['Purchase for 220,000 + 300?', [cr, du]]), say([['Purchase for 220,000 + 300?', [cr, du]]]), two(['Purchase for 220,000 + 300?', [cr, I('', -1)]]),
      two(['Purchase for 7,500?', [st]]), two(['Purchase for 7,500?', [st], box]), two(['Purchase for 7,500?', [cr], box]),
      two(['Purchase for 20,000?', [I('Standing', 0.27)], box]), two(['Purchase for 20,000?', [I('Standing', 0.145, { extra: true })], box]), two(['Purchase for 20,000?', [I('Credits', 0.225)]]),
      two(['Purchase fore 1 50?', [pl]]), two(['Purchase fore 1 50?', [I('Platinum', 0.1, { lone: true, apart: 0.2 })]]), two(['Purchase for 1 20,000?', [Object.assign({}, st, { lone: true, apart: 0.06 })]]),
      two(['Purchase for 1 20,000?', [st]]), two(['Purchase for 3007', [pl]]), say([['Purchase for 150?', [pl]], ['Purchase for 150?', [cr]]]), two(['Purchase for 220,000 + 300?', [cr]])];
    const want = ['220000 Credits+300 Ducats sure', '220000 Credits+300 Ducats', '220000 Credits+300 ?', '7500 Standing sure', '7500 Standing sure', '7500 Standing', '20000 Standing', '20000 Standing', '20000 Credits',
      '150 Platinum sure', '150 Platinum', '120000 Standing sure', '120000 Standing', '3007 Platinum', '150 ?', '220000 ?+300 ?'];
    return got.join() === want.join() || got.map((g, i) => g === want[i] ? '' : i + ': ' + g + ' for ' + want[i]).filter(Boolean).join('; ');
  });
  T('vendor read, looks: a quantity two looks read alike leaves its price sure, for all of them; read once or two ways, it does not', () => {
    const q = n => V.parse([L(20, 'Madeup Shard'), L(400, 'CONFIRM QUANTITY')].concat(n ? [L(420, String(n))] : [], [Object.assign(L(440, 'Purchase for 7,500?'), { icons: [{ kind: 'Standing', gap: 0.145, extra: false, lone: false, apart: 0 }] }), L(480, 'PURCHASE'), L(480, 'CANCEL', 300)]), Object.assign({ panel: 'left' }, ctx));
    const say = l => { const m = V.merge(l.map(q)); return m.item.qty + (m.uncertain ? '' : ' sure'); };
    const got = [say([6, 6]), say([6, 0]), say([6, 5]), say([1, 1])].join();
    return got === '6 sure,6,6,1 sure' || got;
  });
  T('vendor read, looks: a title in no list is one name for two looks that read it alike, without OCR\'s capitals or the star after it; a number after it stays', () => {
    const q = t => V.parse([].concat(t ? [L(20, t)] : [], [L(400, 'CONFIRM QUANTITY'), L(420, '6'), L(440, 'Purchase for 7,500 Credits?'), L(480, 'PURCHASE'), L(480, 'CANCEL', 300)]), Object.assign({ panel: 'left' }, ctx));
    const say = l => { const i = V.merge(l.map(q)).item; return i.name + ' ' + i.qty + (i.same ? ' same' : ''); };
    const got = [say(['Madeup PaCk', 'Madeup Pack']), say(['Madeup Pack Gr', 'Madeup Pack']), say(['Madeup Pack II', 'Madeup Pack']), say(['', 'Madeup Pack', 'Madeup PaCk'])].join();
    return got === 'Madeup Pack 6 same,Madeup Pack 6 same,Madeup Pack II 6,Madeup Pack 6 same' || got;
  });
  T('vendor read, looks: a one-line price two looks read alike needs no third look for its currency or the ware\'s name; one not read alike, or read with a gap, does', () => {
    const more = l => V.more(l.map(t => baro(t)));
    return !more(['Purchase for 220,000 + 300?', 'Purchase for 220,000 + 300?']) && more(['Purchase for 220,000 + 3007', 'Purchase for 220,000 + 300?']) && more(['Purchase for 1 50?', 'Purchase for 1 50?']) && more(['Purchase for 150?']);
  });
})(window.PantheonTest);
