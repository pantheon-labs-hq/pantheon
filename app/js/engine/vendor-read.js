// Pantheon engine: a vendor's prices read from the game's confirm panel (2026-12-21, the owner: "I want this to work for
// all vendors with items that have variable prices", automated, "very quick and responsive so I don't have to stare at
// something intentionally"; design: Control-Center pantheon-notes/design/vendor-natahgasa.md, "Build plan").
// Pure: no page, no file, no screen. The helper (Pantheon.VendorPrices.psm1) crops the panel column of the game window,
// reads its lines with Windows' own OCR and runs parse() here; the engine tests run it on made-up lines.
//
// A vendor shows a ware's price only on its confirm panel ("CONFIRM PURCHASE", then "Purchase for:" and one line per
// currency, "<owned>/<cost> <currency>"). Only the cost and the currency are kept: the owned count is dropped here and
// never returned. Item and currency names are matched against the game's names; anything unclear is marked uncertain
// (with why), never guessed: an unmatched name is null, a number OCR had to mend is uncertain.
//
// (2026-12-26) Syndicates, Baro and the Market write the price on the header's own line with icons for the currencies
// ("Purchase for <icon> 7,500?"). One amount under a standing box is Standing, sure once two looks agree; any other
// currency there is left open, for purchases.js and the helper to settle from the price lists or the inventory.
//
// A line is { x, y, w, h, text } in the crop's pixels (Pantheon.RelicScreen.psm1 Read-PantheonRelicOcrLines).
// Needs engine/screenread.js (PantheonScreenRead.likeness, closest).
// This file runs in chakra.dll too: no `??`, no `?.`, no `{ ...object }`, no bare `globalThis`.
'use strict';

(function (global) {
  const S = global.PantheonScreenRead || (typeof require === 'function' ? require('./screenread.js') : null);
  const ITEM_MIN = 0.85, CURRENCY_MIN = 0.8, SURE = 0.94;
  // Words of the panel itself, never an item or a currency.
  const PANEL_WORDS = ['confirm purchase', 'confirm quantity', 'obtain the following items', 'purchase for', 'purchase', 'cancel', 'confirm', 'back', 'esc', 'items required', 'owned', 'purchase limit reached'];
  // Currencies that are not resources in DE's export (the vendor screens name them so).
  const CURRENCIES = ['Platinum', 'Credits', 'Ducats', 'Standing', 'Aya', 'Regal Aya', 'Void Traces', 'Kuva', 'Chips', 'Steel Essence', 'Vosfor', 'Pathos Clamp', 'Stock'];
  // (2026-12-23, DE's Update 38 and 45 notes) Credits go by other names in some places: Höllars in Höllvania, Bits in Fornax
  // and Perita. One balance: stored as Credits, the shown name kept (shown). Chips are their own resource, never Credits.
  const CREDIT_NAMES = ['H\u00f6llars', 'Hollars', 'Bits'];

  function squeeze(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }

  // The lines put together by row (OCR splits "1,234/64" from "Universal Amniotika" now and then), left to right.
  function rows(lines) {
    const ls = (lines || []).filter(function (l) { return l && typeof l.text === 'string' && l.text.trim(); })
      .map(function (l) { return { x: Number(l.x) || 0, y: Number(l.y) || 0, w: Number(l.w) || 0, h: Math.max(1, Number(l.h) || 1), text: String(l.text).trim(), icons: l.icons || null }; })
      .sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    const out = [];
    ls.forEach(function (l) {
      const mid = l.y + l.h / 2;
      let row = null;
      for (let i = 0; i < out.length; i++) { const r = out[i]; if (Math.abs(r.mid - mid) <= Math.max(r.h, l.h) * 0.5) { row = r; break; } }
      if (!row) { row = { mid: mid, y: l.y, h: l.h, parts: [] }; out.push(row); }
      row.parts.push(l); row.h = Math.max(row.h, l.h); row.y = Math.min(row.y, l.y);
    });
    return out.map(function (r) {
      r.parts.sort(function (a, b) { return a.x - b.x; });
      return { x: r.parts[0].x, x2: Math.max.apply(null, r.parts.map(function (p) { return p.x + p.w; })), y: r.y, h: r.h, icons: r.parts.reduce(function (a, p) { return a || p.icons; }, null), text: r.parts.map(function (p) { return p.text; }).join(' ').replace(/\s+/g, ' ').trim() };
    }).sort(function (a, b) { return a.y - b.y; });
  }

  // How much a row looks like one of the panel's own words (0-1).
  function panelLike(text, word) { return S ? S.likeness(text, word) : (squeeze(text) === squeeze(word) ? 1 : 0); }

  // A number as OCR gave it: "38,706", "38.706", "38 706", with O for 0, l or I for 1, S for 5, B for 8.
  // Returns { n, mended, bare } or null. A separator must be followed by three digits (thousands), else it is no number.
  // bare: four digits or more with no separator. The game always writes one, so OCR lost it or took it for a digit
  // (2026-12-27, a real panel's 5,000 read "51000"): never sure (NO_COMMA), whichever number it is.
  function number(text) {
    let t = String(text || '').trim();
    if (!t) return null;
    const mendedText = t.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
    const mended = mendedText !== t;
    t = mendedText;
    if (!/^\d{1,3}(?:[ ,.]\d{3})*$|^\d+$/.test(t)) return null;
    const n = Number(t.replace(/[ ,.]/g, ''));
    return isFinite(n) && n > 0 && n < 1e10 ? { n: n, mended: mended, bare: /^\d{4,}$/.test(t) } : null;
  }

  const NO_COMMA = 'the number was read without its comma';

  // One cost row: "<owned>/<cost> <currency>" (or "<cost> <currency>" when OCR lost the owned part).
  // Returns { amount, currency, conf, uncertain, why: [] } or null when the row is no cost row. The owned count is read
  // past only, never kept.
  const DIGITISH = '[0-9OoIl|SB][0-9OoIl|SB ,.]*';
  const COST_SPLIT = new RegExp('^(?:' + DIGITISH + ')\\s*/\\s*(' + DIGITISH + ')\\s+([A-Za-z][A-Za-z\u00c0-\u024f\'\\- ]{1,60})$');
  const COST_ALONE = new RegExp('^(' + DIGITISH + ')\\s+([A-Za-z][A-Za-z\u00c0-\u024f\'\\- ]{1,60})$');
  function costRow(text, currencies) {
    const t = String(text || '').replace(/^purchase\s*for\s*:?\s*/i, '').trim()
      // (2026-12-23, his shard panel) The currency's icon before "owned/cost", read as a sign or a letter or two: left out.
      .replace(/^(?:[^0-9A-Za-z]{1,4}|[A-Za-z]{1,2}[^0-9A-Za-z\s]?\s+)(?=[0-9OoIl|SB][0-9OoIl|SB ,.]*\s*\/)/, '')
      // (2026-12-27, a real panel) A sign after the currency's name ("Hive-Drowned Core _"), the scene behind read as text: left out.
      .replace(/([A-Za-z\u00c0-\u024f])[^0-9A-Za-z\u00c0-\u024f]{1,4}$/, '$1').trim();
    let m = COST_SPLIT.exec(t), split = true;
    if (!m) { m = COST_ALONE.exec(t); split = false; }
    if (!m) return null;
    // The number's last digits may run into the name ("38,706 Chips" read "38,7O6Chips" is not taken: the space is needed).
    let numText = m[1].trim(), name = m[2].trim();
    // A trailing letter OCR took for a digit belongs to the name only when the number then reads (rare): left as is.
    let num = number(numText);
    // (2026-12-23, seen on a made-up panel) The slash lost: "40 60 Madeup Capillary" is "40/60". The last number is
    // taken as the cost, unsure (it may also be one number with a space for its thousands, "38 706").
    let noSlash = false;
    if (!num && !split) { const ps = numText.split(/\s+/); if (ps.length === 2 && number(ps[0]) && number(ps[1])) { num = number(ps[1]); noSlash = true; } }
    // (2026-12-25, a real panel) A space inside a short number after a slash that was read: "<owned>/1 10" is 110. All
    // that stands between the slash and the name is the cost; unsure, so another look has to say the same.
    let spaced = false;
    if (!num && split && /^\S+(?: \S+)+$/.test(numText) && !/[,.]/.test(numText)) { num = number(numText.replace(/ /g, '')); spaced = !!num; }
    if (!num) return null;
    const why = [];
    if (spaced) why.push('the number was read with a space in it');
    if (noSlash) why.push('the slash was not read: the owned count and the cost may be mixed up');
    else if (!split) why.push('the owned count and the cost were not told apart');
    if (num.mended) why.push('a digit was mended');
    if (num.bare) why.push(NO_COMMA);
    const hit = S ? S.closest(name, currencies, CURRENCY_MIN) : null;
    if (!hit) why.push('currency not recognised');
    else if (hit.conf < SURE) why.push('currency read loosely');
    else if (hit.rival) why.push('another currency is as near: ' + hit.rival);
    const credit = hit && CREDIT_NAMES.indexOf(hit.name) >= 0;
    const out = { amount: num.n, currency: hit ? (credit ? 'Credits' : hit.name) : null, conf: hit ? hit.conf : 0, uncertain: why.length > 0, why: why };
    if (credit) out.shown = hit.name;
    return out;
  }

  // An item row: "5 x Vosfor Cache", "Umbra Forma". Returns { name, qty, conf } or null.
  function itemRow(text, items) {
    const m = /^\s*(\d{1,4})\s*[xXÃ]\s*(.+)$/.exec(String(text || ''));
    const qty = m ? Number(m[1]) : 1, name = (m ? m[2] : String(text || '')).replace(/\s+x\s*[\d,.]+\s*$/i, '').trim();
    if (!name || name.length < 3 || /\d\s*\/\s*\d/.test(name)) return null;
    const hit = S ? S.closest(name, items, ITEM_MIN) : null;
    if (!hit) return null;
    // (2026-12-25) Another ware's name just as near ("... Left Gauntlet", "... Right Gauntlet"): never called sure.
    return hit.rival && hit.conf >= SURE ? { name: hit.name, qty: qty, conf: 0.9, rival: hit.rival } : { name: hit.name, qty: qty, conf: hit.conf };
  }

  // (2026-12-23) The panel's own lines, matched as WHOLE lines, never as words inside a line (a description says
  // "Purchased weapon requires ..."). Two places show a price (the owner's screenshots, relayed by the lead): the
  // middle confirm panel and a left-anchored panel. Both: a header ("CONFIRM PURCHASE", or "CONFIRM QUANTITY" with a
  // quantity row under it), then "Purchase for:" or "Obtain the following items:", then the cost lines down to the
  // buttons (CONFIRM or PURCHASE, with CANCEL). Everything above the header is never a price: a syndicate's standing
  // box ("have/need"), "Capacity cost: 5", "<n> OWNED" (the player's own count, dropped), "<n> REQUIRED", a stat table.
  // Only "<n> PER CUSTOMER" is kept, as the purchase limit.
  const HEADERS = ['confirm purchase', 'confirm quantity'];
  const LEADS = ['obtain the following items', 'purchase for'];
  function whole(text, words) {
    const t = String(text || '').replace(/[:.\s]+$/, '');
    let best = 0, which = -1;
    words.forEach(function (w, i) { const k = panelLike(t, w); if (k > best) { best = k; which = i; } });
    return best >= 0.8 ? which : -1;
  }
  function leadRow(text) {
    if (/^purchase\s*f[o0]r\s*:/i.test(String(text || ''))) return 1;
    // (2026-12-23) OCR garbles the first word now and then ("Purchase" read as signs and odd letters): a short line
    if (/^.{0,14}\bf[o0]r\s*:\s*$/i.test(String(text || ''))) return 1;
    // (2026-12-23, the lead: Helamek's arcanes, 5,000 standing each) The price on the lead line itself, after "for:"
    // and the currency's icon, the words before it garbled or not.
    if (/^.{0,24}\bf[o0]r\s*:\s*[^A-Za-z0-9]{0,4}\s*[0-9OoIl|SB][0-9OoIl|SB ,.]*\s*$/i.test(String(text || ''))) return 1;
    if (oneLine(text)) return 1;
    if (/f[o0]ll[o0]w\w*\s+items?\s*:?\s*$/i.test(String(text || ''))) return 0;
    return whole(text, LEADS);
  }
  // (2026-12-25, the owner's panels at Baro Ki'Teer) The whole price on the lead line, no colon, no owned count, each
  // currency an icon only: "Purchase for <icon> 220,000 + <icon> 300?". Returns [{ n, mended }] or null. Which currency an
  // icon stands for is not read here: the helper settles it with the prices the game itself gives for that visit
  // (Set-PantheonVendorTraderPrice). until: the text ended in the question mark, so the last digit is no "?" read as one.
  // (2026-12-26, a real evening: "Purchase forg 120,000?", "Purchase for' 7,500?", "Purchase fore 1 50?") The icon may
  // hang on to "for" as a letter or a sign, and a short amount may have a space in it: 150, unsure.
  function oneLine(text) {
    const m = /^\W{0,3}(\S{6,10})\s+f[o0]r(?:[^\s0-9]{0,2}\s+|[^\s0-9]{1,2}(?=\d))(.+)$/i.exec(String(text || ''));
    if (!m || panelLike(m[1], 'purchase') < 0.7) return null;
    const parts = m[2].split('+'), out = [];
    for (let i = 0; i < parts.length; i++) {
      const p = /^[^0-9]{0,8}?([0-9OoIl|SB][0-9OoIl|SB ,.]*?)\s*(\?*)\s*$/.exec(parts[i].trim());
      if (!p || !/\d/.test(p[1])) return null;
      // "220,000 300": the plus sign lost between two amounts (thousands never have both signs).
      const bits = /[,.]/.test(p[1]) ? p[1].trim().split(/\s+/) : [p[1].trim()];
      // (2026-12-26, a real panel) A number's first digits set apart ("1 50,000"): joined where a number can be written so.
      // An icon read as one letter or digit before the amount ("0 220,000") goes; a digit there may still have been the
      // number's own. Either way another look must read it whole.
      let split = false, joined = false;
      if (bits.length > 1 && /^[1-9]\d?$/.test(bits[0]) && /^\d{1,3}[,.]\d{3}/.test(bits[1]) && bits[0].length + bits[1].search(/[,.]/) <= 3) { bits.splice(0, 2, bits[0] + bits[1]); split = joined = true; }
      else if (bits.length > 1 && bits[0].length === 1) { split = /[1-9Il|SB]/.test(bits[0]); bits.shift(); }
      const apart = bits.length === 1 && /^\d{1,3}(?: \d{1,2}){1,2}$/.test(bits[0]);
      if (apart) bits[0] = bits[0].replace(/ /g, '');
      for (let k = 0; k < bits.length; k++) { const n = number(bits[k]); if (!n) return null; n.spaced = apart || (split && k === 0); n.joined = apart || joined; n.until = i < parts.length - 1 || k < bits.length - 1 || !!p[2]; out.push(n); }
    }
    return out.length && out.length <= 4 ? out : null;
  }
  // (2026-12-26) A syndicate's standing beside its rank, "<have>/<most>", above the header. OCR joins the rank's digit to
  // it, reads the slash as an n and leaves a letter or a sign after it. The most has thousands.
  // (2026-12-27, a real panel) Standing's icon read as a letter set apart ("B 30,000", "g 12,345/30,000"), on every look:
  // left out before a number written with its commas. In BOX the syndicate's rank may stand before it ("5 g 12,345/30,000"). Not a letter that may be a lost first digit (O, I, l, S).
  const ICON_LETTER = /^\s*[^\s0-9oil|s]\s+(?=[1-9]\d{0,2}(?:,\d{3})+\s*$)/i;
  const BOX = /^\s*(?:\d{1,2}\s+)?(?:[A-HJKMNP-RT-Za-hjkmnp-rt-z]\s+)?(?:[0-9][0-9OoIl ,.]*\s*[\/n]|\/)\s*[0-9OoIl][0-9OoIl ,.]*[,.]\s?[0-9OoIl]{3}\W{0,3}[a-z]?\W{0,3}$|^\s*[0-9][0-9 ,.]*\s*\/\s*[0-9][0-9 ,.]*\s*$/;
  // (2026-12-26) What the picture showed before a number of a one-line price (Get-PantheonVendorPriceIcons in
  // Pantheon.VendorPrices.psm1, FindPriceIcon in PantheonVendor.cs), put on its cost: the icon names the currency, and the
  // space from it to the number tells whether a digit was lost there. On 14 real panels that space was 0.14 to 0.15 of the
  // unit after the banner of Standing and 0.10 to 0.11 after any other; a digit takes 0.12 more. A cost named so is sure
  // once two looks read it alike (twice, merge).
  const GAP_MOST = { Standing: 0.2, other: 0.165 }, APART_MOST = 0.11;
  function byIcon(c, ic, n) {
    if (!ic || !ic.kind) return;
    const drop = function (w) { c.why = c.why.filter(function (x) { return x !== w; }); };
    c.seen = ic.kind;
    if (c.currency && c.currency !== ic.kind) { c.why.push('the icon is not that of ' + c.currency); c.twice = false; return; }
    drop('the currency is shown as an icon'); drop('read once so far');
    c.currency = ic.kind; c.conf = 1;
    // A number read in pieces is whole when nothing fits between them; a first digit left out as an icon was one when the
    // real icon stands before the rest.
    if (n.spaced && !ic.extra && (n.joined ? ic.lone && ic.apart <= APART_MOST : !ic.lone)) drop('the number was read with a space in it');
    if (ic.extra || ic.gap > (GAP_MOST[ic.kind] || GAP_MOST.other)) c.why.push('a digit before the number may be lost');
    if (!n.until) c.why.push('the end of the price was not read');
    c.twice = !c.why.length;
    c.why.unshift('read once so far');
  }
  const BARE = /^[^A-Za-z0-9]{0,3}\s*([0-9OoIl|SB][0-9OoIl|SB ,.]*)\s*$/;

  // The panel in a crop's OCR lines. ctx: { items: [names], currencies: [names] (CURRENCIES are added), logItem:
  // the item's name from the game's log (its PopulateInfo line), when the helper knows it }.
  // Returns { found, item: { name, qty, conf, from } | null, costs: [{ amount, currency, conf, uncertain, why }],
  //   uncertain, flags: [], missing: [{ x, y, h, currency }], shop, header, lead, limit, noPrice }. found: the panel's
  // header or its "Purchase for:" / "Obtain the following items:" line was seen. shop: the same as found (the reader
  // looks fast while it is; 2026-12-22: shop words in chat and signs no longer count). missing: cost rows where OCR read
  // the currency but not its number (Windows' OCR drops a token like "987,654/38,706" whole, 2026-12-22): the helper
  // looks at the part left of x again, stretched, and parses anew. noPrice: the panel is up but shows no price
  // ("price line not recognised": the header without a lead line we know; 2026-12-23, the lead: never taken to mean there is no price). A cost with no currency name after it (an icon only) is the vendor's standing when the
  // standing box ("have/need" above the header) is there, else its currency is not read (null), never guessed.
  // ready(ctx): the names made ready once for many readings (the helper keeps the answer; 2026-12-25), and parse() does it
  // by itself for a plain ctx. logItem and panel are carried over.
  // (2026-12-27) Packs and boxes the game data has no name for, by the title their panel shows (the same names as in
  // app/data/labels.json). Seen on kept panels: price and currency were read, and only the unknown name left them unsure
  // until the log's line came, 2 to 12 seconds later. Added here, not in prepare: a list of names already kept lacks them.
  const PACKS = ['Forma Bundle', 'Omni Forma Bundle', 'Void Surplus', 'Vosfor Pack', 'Relic Pack'];
  function ready(ctx) {
    ctx = ctx || {};
    const make = S && S.index ? S.index : function (l) { return l; };
    return { prepared: true, itemIndex: make((ctx.items || []).length ? ctx.items.concat(PACKS).filter(Boolean) : []), currencyIndex: make(CURRENCIES.concat(CREDIT_NAMES).concat((ctx.currencies || []).filter(Boolean))), logItem: ctx.logItem, panel: ctx.panel };
  }
  function parse(lines, ctx) {
    ctx = ctx || {};
    if (!ctx.prepared) ctx = ready(ctx);
    const items = ctx.itemIndex, currencies = ctx.currencyIndex;
    const rs = rows(lines);
    const out = { found: false, item: null, costs: [], uncertain: false, flags: [], missing: [], shop: false, header: '', lead: '', limit: null, noPrice: false, panel: ctx.panel || '' };
    let header = -1, lead = -1, buttons = -1;
    for (let i = 0; i < rs.length; i++) {
      if (header < 0) { const h = whole(rs[i].text, HEADERS); if (h >= 0) { header = i; out.header = HEADERS[h]; continue; } }
      if (lead < 0 && i > header) { const l = leadRow(rs[i].text); if (l >= 0) { lead = i; out.lead = LEADS[l]; continue; } }
      if (lead >= 0 && buttons < 0 && i > lead && /\bcan[cg]\w*\b/i.test(rs[i].text) && !/\d/.test(rs[i].text)) buttons = i;
    }
    if (header < 0 && lead < 0) { out.flags.push('no confirm panel'); return out; }
    out.found = true; out.shop = true;
    if (lead < 0) out.flags.push('"Purchase for" not read');
    // Where the panel stands in the crop (2026-12-25), for a closer look at it alone: from the first row to the buttons,
    // the rows that start near its own left edge (a vendor's list beside it left out).
    const own = lead >= 0 ? lead : header, unitH = rs[own].h, last = buttons >= 0 ? buttons : rs.length - 1;
    const near = rs.filter(function (q, i) { return i <= last && q.x >= rs[own].x - 6 * unitH && q.x <= rs[own].x + 14 * unitH; });
    out.box = { x: Math.min.apply(null, near.map(function (q) { return q.x; })), y: rs[0].y, x2: Math.max.apply(null, near.map(function (q) { return q.x2; })), y2: rs[last].y + rs[last].h, h: unitH };
    if (header >= 0) out.headerAt = { x: rs[header].x, y: rs[header].y, x2: rs[header].x2, h: rs[header].h };
    const top = header >= 0 ? header : lead;
    // Above the header: the purchase limit kept; the standing box noted; nothing else read as a price.
    let standingBox = false;
    for (let i = 0; i < top; i++) {
      const t = rs[i].text;
      const lm = /^\s*(\d{1,4})\s*per\s*customer\s*$/i.exec(t);
      if (lm) out.limit = Number(lm[1]);
      if (BOX.test(t)) standingBox = true;
    }
    // The quantity: a number alone between the header and the lead line (arrows around it).
    let qty = 1;
    if (out.header === 'confirm quantity') {
      let q = null;
      // (2026-12-23, his arcane panels) Only the two rows under the header: a stat's number further down is no quantity.
      for (let i = header + 1; i < Math.min(header + 3, lead >= 0 ? lead : rs.length); i++) { const m = /^[^0-9A-Za-z]{0,4}(\d{1,4})[^0-9A-Za-z]{0,4}$/.exec(rs[i].text); if (m) { q = Number(m[1]); break; } }
      if (q === null) out.flags.push('quantity not read: taken as 1');
      else { qty = q; if (q !== 1) out.flags.push('quantity ' + q + ': the costs may be for ' + q); }
    }
    out.qty = qty;
    // The cost rows: from the lead line down (its own row too, when the first cost is on it), to the buttons.
    // (2026-12-23, the lead: a partial price was called sure) The costs are complete only when every row between the
    // lead line and the buttons gave a cost, and no gap between those rows is wide enough to hide a row OCR dropped
    // whole (the owner's panels: lead to first cost about 1.9 of the lead line's height, cost to cost about 1.7, last
    // cost to the buttons about 3.5 [S] his left panels, 2026-12-23).
    // out.gaps: where such a row should stand, for a closer look there (2026-12-25; at a vendor the Chips row of two
    // panels in five was left out by every look).
    const used = {}, costAt = [], badAt = [], gapAt = function (y) { if (!out.gaps.some(function (g) { return Math.abs(g.y - y) < g.h; })) out.gaps.push({ x: rs[lead].x, y: y, h: rs[lead].h, top: rs[lead].y + rs[lead].h }); };   // (top: the lead line's lower edge, for a row close below it)
    out.gaps = [];
    let incomplete = false;
    if (lead >= 0) {
      const end = buttons >= 0 ? buttons : rs.length;
      const line = oneLine(rs[lead].text);
      if (line) {
        // (2026-12-26) One amount with a standing box above it is standing. Its first digit is lost now and then (a lone 1), so
        // two looks must read it alike (twice, merge) before it is sure.
        const standing = standingBox && line.length === 1;
        line.forEach(function (n) {
          const why = standing ? ['read once so far'] : ['the currency is shown as an icon']; if (n.mended) why.push('a digit was mended'); if (n.bare) why.push(NO_COMMA); if (n.spaced) why.push('the number was read with a space in it');
          out.costs.push({ amount: n.n, currency: standing ? 'Standing' : null, conf: standing ? 1 : 0, uncertain: true, twice: standing && why.length === 1, why: why, icon: true, until: n.until, y: rs[lead].y });
        });
        const icons = rs[lead].icons;
        if (icons && icons.length === line.length) out.costs.forEach(function (c, i) { byIcon(c, icons[i], line[i]); });
        out.oneLine = true; used[lead] = true;
      }
      for (let i = line ? lead + 1 : lead; i < end && out.costs.length + out.missing.length < 6; i++) {
        // The lead line's own words up to "for:" are no cost: what follows them may be one ("for: <icon> 5,000").
        const own = i === lead ? rs[i].text.replace(/^.*?\bf[o0]r\s*:\s*/i, '') : rs[i].text;
        if (i === lead && own === rs[i].text && !/^purchase/i.test(own)) continue;
        const plain = own.replace(ICON_LETTER, ''), c = costRow(own, currencies);
        if (c) { c.y = rs[i].y; out.costs.push(c); used[i] = true; costAt.push(i); continue; }
        const bare = BARE.exec(plain), num = bare ? number(bare[1].trim()) : null;
        if (num) {
          const why = []; if (num.mended) why.push('a digit was mended'); if (num.bare) why.push(NO_COMMA);
          if (!standingBox) why.push('currency not read');
          const once = /[A-Za-z]/.test(own) && plain !== own; if (once) why.unshift('read once so far');   // (two looks must read it alike)
          out.costs.push({ amount: num.n, currency: standingBox ? 'Standing' : null, conf: standingBox ? 1 : 0, uncertain: why.length > 0, twice: once && why.length === 1, why: why, icon: true, y: rs[i].y });
          used[i] = true; costAt.push(i); continue;
        }
        const alone = i > lead && S ? S.closest(rs[i].text.replace(/^[^A-Za-z]+/, ''), currencies, CURRENCY_MIN) : null;
        if (alone && !/\d/.test(rs[i].text)) { out.missing.push({ x: rs[i].x, y: rs[i].y, h: rs[i].h, currency: alone.name }); used[i] = true; costAt.push(i); out.flags.push('the cost in ' + alone.name + ' was not read'); continue; }
        if (i === lead) continue;
        // A row under the lead line that gave nothing: a cost row OCR garbled, when it starts where the cost rows do
        // (within 4 of the lead line's heights of its left edge; his rows start about 2 in, after the icon). Text
        // further aside (the vendor's list beside a panel) is not the panel's.
        if (buttons >= 0) { if (rs[i].text.replace(/[^A-Za-z0-9]/g, '').length >= 2 && Math.abs(rs[i].x - rs[lead].x) <= 4 * rs[lead].h) { incomplete = true; badAt.push(rs[i].y); out.flags.push('a cost row was not read'); gapAt(rs[i].y); } continue; }
        if (out.costs.length || out.missing.length) break;
      }
      if (buttons < 0 && (out.costs.length || out.missing.length)) { incomplete = true; out.flags.push('the buttons were not read: the costs may be incomplete'); }
      // (2026-12-27, a real panel: "<icon> 30,000" at Bird 3, sharp on the screen and left without a price by all four looks) No row
      // gave a cost: the place of the only one is told by the space between the lead line and the buttons, as panels differ in
      // it (1.25 heights below the lead line of 3.3 there, 1.9 of 5.4 on others). More than 6.2 has room for two rows.
      if (!costAt.length && !out.oneLine && !badAt.length && !out.missing.length && buttons >= 0 && ctx.panel === 'left') {
        const room = (rs[buttons].y - rs[lead].y) / rs[lead].h;
        if (room > 6.2) { gapAt(rs[lead].y + 1.9 * rs[lead].h); gapAt(rs[lead].y + 3.6 * rs[lead].h); }
        else if (room >= 2.6) gapAt(rs[lead].y + 0.37 * room * rs[lead].h);
      }
      if (costAt.length && ctx.panel === 'left') {   // the spacing is the left panel's; the centre one's is not known
        const unit = rs[lead].h, tops = [rs[lead].y].concat(costAt.filter(function (i) { return i !== lead; }).map(function (i) { return rs[i].y; }));
        let gap = false;
        for (let k = 1; k < tops.length; k++) if (tops[k] - tops[k - 1] > 2.6 * unit) { gap = true; gapAt(tops[k - 1] + (k === 1 ? 1.9 : 1.7) * unit); }
        if (buttons >= 0 && rs[buttons].y - tops[tops.length - 1] > 4.4 * unit) { gap = true; gapAt(tops[tops.length - 1] + (tops.length === 1 ? 1.9 : 1.7) * unit); }
        if (gap) { incomplete = true; out.flags.push('a gap where a cost row may have been dropped'); }
      }
    }
    // Where the panel's rows stand, for merge(): the lead line, the buttons, the line's height, the rows that gave nothing.
    if (lead >= 0 && buttons >= 0) out.span = { y: rs[lead].y, end: rs[buttons].y, h: rs[lead].h, bad: badAt };
    out.complete = lead >= 0 && !incomplete && out.costs.length > 0 && !out.missing.length;
    // Two rows of one currency: OCR read a line twice. Kept once.
    const seen = {}; out.costs = out.costs.filter(function (c) { if (!c.currency) return true; if (seen[c.currency]) return false; seen[c.currency] = 1; return true; });
    if (!out.costs.length && !out.missing.length) { out.noPrice = true; out.flags.push(lead < 0 ? 'price line not recognised' : 'no cost read'); }
    // The item: the best match among the other rows above the buttons (not the panel's own words, not a cost row).
    // (2026-12-25, Baro's sealed box) What a box may hold is listed under "POSSIBLE REWARDS": none of it is the ware.
    let best = null, listAt = -1;
    for (let i = 0; i < top && listAt < 0; i++) if (panelLike(rs[i].text, 'possible rewards') >= 0.8) listAt = i;
    for (let i = 0; i < (listAt >= 0 ? listAt : buttons >= 0 ? buttons : rs.length); i++) {
      if (used[i] || i === header || i === lead) continue;
      const t = rs[i].text;
      if (PANEL_WORDS.some(function (w) { return panelLike(t, w) >= 0.8; })) continue;
      const hit = itemRow(t, items);
      if (hit && (!best || hit.conf > best.conf)) best = hit;
    }
    // (2026-12-25) A long title stands on two lines ("Tauforged Azure" over "Archon Shard"), and one of them alone can be
    // another ware's whole name: two rows above the header, close together, are also read as one name, which then wins.
    for (let i = 0; i + 1 < (listAt >= 0 ? listAt : top); i++) {
      const a = rs[i], b = rs[i + 1];
      if (b.y - a.y > 2 * Math.max(a.h, b.h) || /\d\s*\/\s*\d/.test(a.text + b.text)) continue;
      if (PANEL_WORDS.some(function (w) { return panelLike(a.text, w) >= 0.8 || panelLike(b.text, w) >= 0.8; })) continue;
      const hit = itemRow(a.text + ' ' + b.text, items);
      if (hit && (!best || !best.joined || hit.conf > best.conf)) { best = hit; best.joined = true; }
    }
    if (best) { best.from = 'screen'; delete best.joined; }
    // (2026-12-23, the lead: boosters and packs had no name) No known name above the header: the shown title as it was
    // read ("5 x Kuva", "3 Day Affinity Booster"), marked as text only (conf 0, so the reading is unsure). The title
    // is the first plain line above the header, after the standing box when there is one.
    if (!best && !ctx.logItem) {
      let from = 0;
      for (let i = 0; i < top; i++) if (BOX.test(rs[i].text)) from = i + 1;
      for (let i = from; i < top && !best; i++) {
        const t = rs[i].text, pack = /^\s*(\d{1,5})\s*[xX\u00d7]\s+([A-Za-z][A-Za-z0-9 '\-]{1,50})$/.exec(t);
        if (pack) { best = { name: pack[2].trim(), qty: Number(pack[1]), conf: 0, from: 'shown text' }; break; }
        if (!/^[A-Za-z0-9][A-Za-z0-9 '\-]{2,50}$/.test(t) || !/[A-Za-z]{3}/.test(t)) continue;
        if (/\b(owned|mastered|required|per customer|details|capacity|blueprints?)\b/i.test(t)) continue;
        best = { name: t.trim(), qty: 1, conf: 0, from: 'shown text' };
      }
    }
    if (ctx.logItem) {
      // The log names the item for certain; the screen's name only confirms it.
      const shown = S ? S.closest(String(ctx.logItem), rs.map(function (r) { return r.text.replace(/^\s*\d{1,4}\s*[xXÃ]\s*/, ''); }), ITEM_MIN) : null;
      if (best && best.name !== ctx.logItem && best.conf >= SURE && !shown) out.flags.push('the log and the screen name differ');
      best = { name: String(ctx.logItem), qty: best && best.name === ctx.logItem ? best.qty : qty, conf: 1, from: shown ? 'log and screen' : 'log' };
    }
    if (best && out.header === 'confirm quantity') best.qty = qty;
    out.item = best;
    if (!best) out.flags.push('item not recognised');
    else if (best.rival) out.flags.push('another ware\'s name is as near: ' + best.rival);
    else if (best.conf < SURE) out.flags.push('item read loosely');
    out.uncertain = !best || best.conf < SURE || !out.costs.length || out.missing.length > 0 || lead < 0 || qty !== 1 || !out.complete ||
      out.flags.indexOf('the log and the screen name differ') >= 0 || out.costs.some(function (c) { return c.uncertain; });
    return out;
  }

  // ---- several looks at one panel (2026-12-25) ----
  // In the game a first look left a cost row out, or a currency, and a second opening had it right (2026-12-23: 4 of 6
  // wares read whole). So a panel that stays up is looked at again, at another size, and its looks are put together.
  // MOST_LOOKS: never more than this for one panel.
  const MOST_LOOKS = 4;
  function votes(reads) {
    // Each currency's amounts with how many looks saw it, and how many of those were sure of it.
    const by = {}, order = [];
    reads.forEach(function (r) {
      (r.costs || []).forEach(function (c, i) {
        // (a one-line price's costs have no names: the first of each look is the same cost, and so on)
        const k = c.currency || (r.oneLine ? '?#' + i : '?' + c.amount);
        if (!by[k]) { by[k] = { currency: c.currency, amounts: {} }; order.push(k); }
        const a = by[k].amounts[c.amount] = by[k].amounts[c.amount] || { amount: c.amount, sure: 0, all: 0, cost: c };
        a.all++; if (!c.uncertain) { a.sure++; if (a.cost.uncertain) a.cost = c; }
        else if (a.cost.uncertain && c.icon && c.why.length < a.cost.why.length) a.cost = c;   // (the look that read it whole)
      });
    });
    return order.map(function (k) {
      const list = Object.keys(by[k].amounts).map(function (n) { return by[k].amounts[n]; })
        .sort(function (a, b) { return b.sure - a.sure || b.all - a.all; });
      return { currency: by[k].currency, first: list[0], second: list[1] || null };
    });
  }
  // (2026-12-25, a real visit: two panels in five had every cost read, but never in one look) Whether the looks together
  // saw the whole panel: each look's rows laid on the others' by their place between the lead line and the buttons.
  // Each cost must have been read alike by two looks, every row any look noticed must be one of them, and the costs' places must leave no gap wide enough for
  // one more row (parse()'s own spacing, the left panel's; -> left).
  function wholeTogether(rs, costs, left) {
    const looks = rs.filter(function (r) { return r.span && r.span.end > r.span.y; });
    if (!left || looks.length < 2 || !costs.length) return false;
    const part = function (r, y) { return (y - r.span.y) / (r.span.end - r.span.y); };
    const mid = function (l) { l.sort(function (a, b) { return a - b; }); return l[Math.floor(l.length / 2)]; };
    const tall = mid(looks.map(function (r) { return (r.span.end - r.span.y) / r.span.h; }));   // lead line to buttons, in line heights
    const at = [];
    for (let i = 0; i < costs.length; i++) {
      const ys = [];
      looks.forEach(function (r) { r.costs.forEach(function (d) { if (d.currency === costs[i].currency && d.amount === costs[i].amount && d.y !== undefined) ys.push(part(r, d.y) * tall); }); });
      if (ys.length < 2 || Math.max.apply(null, ys) - Math.min.apply(null, ys) > 0.8) return false;
      at.push(mid(ys));
    }
    const placed = function (r, y) { const v = part(r, y) * tall; return at.some(function (a) { return Math.abs(a - v) <= 0.6; }); };
    if (!looks.every(function (r) { return r.span.bad.every(function (y) { return placed(r, y); }) && r.missing.every(function (m) { return placed(r, m.y); }) && r.costs.every(function (d) { return d.y === undefined || placed(r, d.y); }); })) return false;
    const rows = [0].concat(at.slice().sort(function (a, b) { return a - b; }));
    for (let i = 1; i < rows.length; i++) { const step = rows[i] - rows[i - 1]; if (step > 2.6 || (i > 1 && step < 1)) return false; }
    return tall - rows[rows.length - 1] <= 4.4;
  }
  // The looks at ONE panel (parse()'s answers, oldest first) as one reading, in parse()'s own shape and with `looks`. A
  // cost is sure when a look was sure of it and no other amount was seen as often; the costs are complete when one look
  // saw a whole panel with every one of them, or the looks together did (wholeTogether). Looks that found no panel say nothing.
  function merge(reads) {
    const rs = (reads || []).filter(function (r) { return r && r.found; });
    if (!rs.length) { const none = reads && reads[0] ? reads[0] : parse([], {}); none.looks = (reads || []).length; return none; }
    if (rs.length === 1) { rs[0].looks = 1; return rs[0]; }
    // (2026-12-26) A one-line price named in one look (the standing box is not read by each) is that price in the others.
    // Two looks that name it differently: neither is taken.
    const most = Math.max.apply(null, rs.map(function (r) { return r.oneLine ? r.costs.length : 0; }));
    for (let i = 0; i < most; i++) {
      const same = rs.filter(function (r) { return r.oneLine && r.costs.length === most; }).map(function (r) { return r.costs[i]; }), named = same.filter(function (c) { return c.currency; });
      if (!named.length) continue;
      const two = named.some(function (c) { return c.currency !== named[0].currency; });
      same.forEach(function (c) {
        if (two) { c.currency = null; c.conf = 0; c.twice = false; c.why.push('the looks saw different icons'); }
        else if (!c.currency) { c.currency = named[0].currency; c.conf = named[0].conf; c.twice = c.why.length === 1; }
      });
    }
    const v = votes(rs), named = v.filter(function (x) { return x.currency; });
    // A bare amount whose currency another look read (an icon's name lost) is that same row, not one more.
    const rows = v.filter(function (x) { return x.currency || !named.some(function (y) { return y.first.amount === x.first.amount; }); });
    const flags = [];
    const costs = rows.map(function (x) {
      const f = x.first, s = x.second, c = { amount: f.amount, currency: x.currency, conf: f.cost.conf, uncertain: true, why: [] };
      if (f.cost.shown) c.shown = f.cost.shown;
      if (f.cost.icon) c.icon = true;
      if (f.cost.until !== undefined) c.until = f.cost.until;
      const clear = !s || f.sure > s.sure || (f.sure === s.sure && f.all > s.all);
      if (!clear) c.why = ['the looks read different amounts: ' + f.amount + ' and ' + s.amount];
      else if (f.sure || (f.cost.twice && f.all >= 2 && !s)) c.uncertain = false;
      else c.why = f.cost.why.slice();
      return c;
    });
    // The row order is that of the look with the most rows.
    const fullest = rs.slice().sort(function (a, b) { return b.costs.length - a.costs.length; })[0];
    const place = function (c) { for (let i = 0; i < fullest.costs.length; i++) if (fullest.costs[i].currency === c.currency) return i; return 99; };
    costs.sort(function (a, b) { return place(a) - place(b); });
    const inOne = costs.length > 0 && rs.some(function (r) { return r.complete && costs.every(function (c) { return r.costs.some(function (d) { return d.currency === c.currency; }); }); });
    const complete = inOne || wholeTogether(rs, costs, rs[0].panel === 'left');
    // The ware: the name most looks were sure of; a longer one that holds the other (a title's second line lost) wins.
    const names = {};
    rs.forEach(function (r) { if (r.item) { const n = names[r.item.name] = names[r.item.name] || { item: r.item, sure: 0, all: 0 }; n.all++; if (r.item.conf >= SURE) n.sure++; if (r.item.conf > n.item.conf) n.item = r.item; } });
    // (2026-12-26) A title that is in no list ("Void Surplus"), read alike by two looks: said so (same), since the game's log can
    // vouch for the ware by its path. The star some wares have after their name is read as one or two letters by some looks
    // ("Omni Forma Bundle Gr"): left out where another look read the title without them (never a number: "Pack II"). Capitals inside a word are OCR's ("Relic PaCk"): the reading with the fewest is taken.
    const caps = function (t) { return (t.match(/[a-z][A-Z]/g) || []).length; }, titles = {};
    const shown = rs.filter(function (r) { return r.item && r.item.from === 'shown text'; }).map(function (r) { return r.item.name; });
    const plain = function (t) { const m = /^(.{6,})\s(?![\dIVXl]+$)\S{1,2}$/.exec(t); return m && shown.some(function (o) { return squeeze(o) === squeeze(m[1]); }) ? m[1] : t; };
    rs.forEach(function (r) { const i = r.item; if (!i || i.from !== 'shown text') return; const k = squeeze(plain(i.name)); (titles[k] = titles[k] || []).push(i); });
    Object.keys(titles).forEach(function (k) {
      const l = titles[k]; if (l.length < 2) return;
      const best = l.slice().sort(function (a, b) { return caps(a.name) - caps(b.name) || a.name.length - b.name.length; })[0], sum = l.reduce(function (n, i) { const o = names[i.name], c = o ? o.all : 0; delete names[i.name]; return n + c; }, 0);
      best.same = true; names[best.name] = { item: best, sure: 0, all: sum };
    });
    const list = Object.keys(names).map(function (k) { return names[k]; }).sort(function (a, b) {
      if (a.sure && b.sure) { if (a.item.name.indexOf(b.item.name) >= 0) return -1; if (b.item.name.indexOf(a.item.name) >= 0) return 1; }
      return b.sure - a.sure || b.all - a.all || b.item.conf - a.item.conf;
    });
    const item = list.length ? list[0].item : null;
    const twoNames = list.length > 1 && list[1].sure > 0 && list[1].sure === list[0].sure && item.name.indexOf(list[1].item.name) < 0;
    const base = rs.slice().sort(function (a, b) { return (b.complete ? 1 : 0) - (a.complete ? 1 : 0); })[0];
    // What was wrong with single looks is dropped where the others made it good; what still is, is said again.
    if (!complete) flags.push('no look saw every cost');
    if (!item) flags.push('item not recognised'); else if (item.conf < SURE) flags.push(item.rival ? 'another ware\'s name is as near: ' + item.rival : 'item read loosely');
    if (twoNames) flags.push('the looks read different wares');
    const differ = rs.every(function (r) { return r.flags.indexOf('the log and the screen name differ') >= 0; });
    if (differ) flags.push('the log and the screen name differ');
    const qtyRead = rs.filter(function (r) { return !r.flags.some(function (f) { return /^quantity not read/.test(f); }); });
    // (2026-12-26) The price on a quantity panel is for all of them (two real panels: 2 for 250,000 where one is 125,000, 6 for
    // 120,000), so a quantity two looks read alike, and none read otherwise, leaves nothing open.
    const qtys = qtyRead.map(function (r) { return r.qty || (r.item ? r.item.qty : 0); }), many = base.header === 'confirm quantity' && qtys.length >= 2 && qtys[0] > 1 && qtys.every(function (q) { return q === qtys[0]; });
    if (many) flags.push('quantity ' + qtys[0] + ': the costs are for all of them');
    else base.flags.forEach(function (f) { if (/^quantity /.test(f) && (!qtyRead.length || !/^quantity not read/.test(f))) flags.push(f); });
    if (item && many) item.qty = qtys[0]; else if (item && qtyRead.length && qtyRead[0].item) item.qty = qtyRead[0].item.qty;
    let missing = [];
    if (!complete) base.missing.forEach(function (m) { if (!costs.some(function (c) { return c.currency === m.currency; })) missing.push(m); });
    const out = { found: true, item: item, costs: costs, uncertain: false, flags: flags, missing: missing, shop: true, header: base.header, lead: base.lead, limit: null, noPrice: !costs.length && !missing.length, complete: complete, looks: rs.length, box: base.box };
    rs.forEach(function (r) { if (r.limit !== null && r.limit !== undefined) out.limit = r.limit; });
    out.uncertain = !item || item.conf < SURE || twoNames || differ || !complete || (item && item.qty !== 1 && base.header === 'confirm quantity' && !many) || costs.some(function (c) { return c.uncertain; });
    return out;
  }
  // Whether the panel should be looked at once more: always a second time (a digit read wrong looks as sure as a right
  // one), a third time while an amount has been seen once only, a fourth while the reading is still unsure.
  // (2026-12-26, a real evening: looks three and four of a one-line price told nothing new) Once two looks read such a
  // price alike and whole, what is open (the icon's currency, the ware's name) comes from the lists and the game's log.
  function more(reads) {
    const rs = (reads || []).filter(function (r) { return r && r.found; }), n = (reads || []).length;
    if (!rs.length || n >= MOST_LOOKS) return false;
    if (n < 2) return true;
    const m = merge(rs);
    if (m.uncertain && rs.length >= 2 && m.complete && rs.every(function (r) { return r.oneLine; }) && votes(rs).every(function (x) { return !x.second && x.first.all >= 2 && x.first.cost.why.length === 1; }) &&
      !m.flags.some(function (f) { return /^quantity not read/.test(f); })) return false;
    if (m.uncertain) return true;
    return n < 3 && votes(rs).some(function (x) { return x.currency && x.first.all < 2; });
  }

  // The names to match, from DE's exports (as the helper keeps them raw): every named thing for items, the resources for
  // currencies. texts: { resources, others: [text] } (ExportResources.json, and ExportWeapons/Warframes/Upgrades/...).
  // Returns { items: [names], currencies: [names] }, each name once.
  function prepare(texts) {
    texts = texts || {};
    const parse1 = function (t) { try { return JSON.parse(t || '{}'); } catch (e) { return {}; } };
    const items = {}, currencies = {};
    const take = function (j, into, alsoInto) {
      Object.keys(j || {}).forEach(function (k) {
        if (!Array.isArray(j[k])) return;
        j[k].forEach(function (r) { if (r && typeof r.name === 'string' && r.name.trim() && r.name.length <= 80) { const n = r.name.replace(/<[^>]+>/g, '').trim(); into[n] = 1; if (alsoInto) alsoInto[n] = 1; } });
      });
    };
    take(parse1(texts.resources), currencies, items);
    (texts.others || []).forEach(function (t) { take(parse1(t), items); });
    return { items: Object.keys(items), currencies: Object.keys(currencies) };
  }

  // The week a reading belongs to: its Monday 00:00 UTC (the game's weekly reset), as "YYYY-MM-DD".
  function weekOf(ms) {
    const d = new Date(Number(ms) || 0);
    if (!isFinite(d.getTime())) return '';
    const day = (d.getUTCDay() + 6) % 7;   // Monday 0
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
    const two = function (n) { return (n < 10 ? '0' : '') + n; };
    return m.getUTCFullYear() + '-' + two(m.getUTCMonth() + 1) + '-' + two(m.getUTCDate());
  }

  const api = { parse: parse, ready: ready, merge: merge, more: more, rows: rows, number: number, costRow: costRow, itemRow: itemRow, prepare: prepare, weekOf: weekOf, CURRENCIES: CURRENCIES };
  global.PantheonVendorRead = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
