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
})(window.PantheonTest);
