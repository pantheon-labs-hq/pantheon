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
      .map(function (l) { return { x: Number(l.x) || 0, y: Number(l.y) || 0, w: Number(l.w) || 0, h: Math.max(1, Number(l.h) || 1), text: String(l.text).trim() }; })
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
      return { x: r.parts[0].x, y: r.y, h: r.h, text: r.parts.map(function (p) { return p.text; }).join(' ').replace(/\s+/g, ' ').trim() };
    }).sort(function (a, b) { return a.y - b.y; });
  }

  // How much a row looks like one of the panel's own words (0-1).
  function panelLike(text, word) { return S ? S.likeness(text, word) : (squeeze(text) === squeeze(word) ? 1 : 0); }

  // A number as OCR gave it: "38,706", "38.706", "38 706", with O for 0, l or I for 1, S for 5, B for 8.
  // Returns { n, mended } or null. A separator must be followed by three digits (thousands), else it is no number.
  function number(text) {
    let t = String(text || '').trim();
    if (!t) return null;
    const mendedText = t.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
    const mended = mendedText !== t;
    t = mendedText;
    if (!/^\d{1,3}(?:[ ,.]\d{3})*$|^\d+$/.test(t)) return null;
    const n = Number(t.replace(/[ ,.]/g, ''));
    return isFinite(n) && n > 0 && n < 1e10 ? { n: n, mended: mended } : null;
  }

  // One cost row: "<owned>/<cost> <currency>" (or "<cost> <currency>" when OCR lost the owned part).
  // Returns { amount, currency, conf, uncertain, why: [] } or null when the row is no cost row. The owned count is read
  // past only, never kept.
  const DIGITISH = '[0-9OoIl|SB][0-9OoIl|SB ,.]*';
  const COST_SPLIT = new RegExp('^(?:' + DIGITISH + ')\\s*/\\s*(' + DIGITISH + ')\\s+([A-Za-z][A-Za-z\u00c0-\u024f\'\\- ]{1,60})$');
  const COST_ALONE = new RegExp('^(' + DIGITISH + ')\\s+([A-Za-z][A-Za-z\u00c0-\u024f\'\\- ]{1,60})$');
  function costRow(text, currencies) {
    const t = String(text || '').replace(/^purchase\s*for\s*:?\s*/i, '').trim()
      // (2026-12-23, his shard panel) The currency's icon before "owned/cost", read as a sign or a letter or two: left out.
      .replace(/^(?:[^0-9A-Za-z]{1,4}|[A-Za-z]{1,2}[^0-9A-Za-z\s]?\s+)(?=[0-9OoIl|SB][0-9OoIl|SB ,.]*\s*\/)/, '').trim();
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
    if (!num) return null;
    const why = [];
    if (noSlash) why.push('the slash was not read: the owned count and the cost may be mixed up');
    else if (!split) why.push('the owned count and the cost were not told apart');
    if (num.mended) why.push('a digit was mended');
    const hit = S ? S.closest(name, currencies, CURRENCY_MIN) : null;
    if (!hit) why.push('currency not recognised');
    else if (hit.conf < SURE) why.push('currency read loosely');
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
    return hit ? { name: hit.name, qty: qty, conf: hit.conf } : null;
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
    if (/f[o0]ll[o0]w\w*\s+items?\s*:?\s*$/i.test(String(text || ''))) return 0;
    return whole(text, LEADS);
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
  function parse(lines, ctx) {
    ctx = ctx || {};
    const items = (ctx.items || []).filter(Boolean), currencies = CURRENCIES.concat(CREDIT_NAMES).concat((ctx.currencies || []).filter(Boolean));
    const rs = rows(lines);
    const out = { found: false, item: null, costs: [], uncertain: false, flags: [], missing: [], shop: false, header: '', lead: '', limit: null, noPrice: false };
    let header = -1, lead = -1, buttons = -1;
    for (let i = 0; i < rs.length; i++) {
      if (header < 0) { const h = whole(rs[i].text, HEADERS); if (h >= 0) { header = i; out.header = HEADERS[h]; continue; } }
      if (lead < 0 && i > header) { const l = leadRow(rs[i].text); if (l >= 0) { lead = i; out.lead = LEADS[l]; continue; } }
      if (lead >= 0 && buttons < 0 && i > lead && /\bcan[cg]\w*\b/i.test(rs[i].text) && !/\d/.test(rs[i].text)) buttons = i;
    }
    if (header < 0 && lead < 0) { out.flags.push('no confirm panel'); return out; }
    out.found = true; out.shop = true;
    if (lead < 0) out.flags.push('"Purchase for" not read');
    const top = header >= 0 ? header : lead;
    // Above the header: the purchase limit kept; the standing box noted; nothing else read as a price.
    let standingBox = false;
    for (let i = 0; i < top; i++) {
      const t = rs[i].text;
      const lm = /^\s*(\d{1,4})\s*per\s*customer\s*$/i.exec(t);
      if (lm) out.limit = Number(lm[1]);
      if (/^\s*[0-9][0-9 ,.]*\s*\/\s*[0-9][0-9 ,.]*\s*$/.test(t)) standingBox = true;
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
    // The cost rows: from the lead line down (its own row too, when the first cost is on it), to the buttons.
    // (2026-12-23, the lead: a partial price was called sure) The costs are complete only when every row between the
    // lead line and the buttons gave a cost, and no gap between those rows is wide enough to hide a row OCR dropped
    // whole (the owner's panels: lead to first cost about 1.9 of the lead line's height, cost to cost about 1.7, last
    // cost to the buttons about 3.5 [S] his left panels, 2026-12-23).
    const used = {}, costAt = [];
    let incomplete = false;
    if (lead >= 0) {
      const end = buttons >= 0 ? buttons : rs.length;
      for (let i = lead; i < end && out.costs.length + out.missing.length < 6; i++) {
        // The lead line's own words up to "for:" are no cost: what follows them may be one ("for: <icon> 5,000").
        const own = i === lead ? rs[i].text.replace(/^.*?\bf[o0]r\s*:\s*/i, '') : rs[i].text;
        if (i === lead && own === rs[i].text && !/^purchase/i.test(own)) continue;
        const c = costRow(own, currencies);
        if (c) { out.costs.push(c); used[i] = true; costAt.push(i); continue; }
        const bare = BARE.exec(own), num = bare ? number(bare[1].trim()) : null;
        if (num) {
          const why = []; if (num.mended) why.push('a digit was mended');
          if (!standingBox) why.push('currency not read');
          out.costs.push({ amount: num.n, currency: standingBox ? 'Standing' : null, conf: standingBox ? 1 : 0, uncertain: why.length > 0, why: why, icon: true });
          used[i] = true; costAt.push(i); continue;
        }
        const alone = i > lead && S ? S.closest(rs[i].text.replace(/^[^A-Za-z]+/, ''), currencies, CURRENCY_MIN) : null;
        if (alone && !/\d/.test(rs[i].text)) { out.missing.push({ x: rs[i].x, y: rs[i].y, h: rs[i].h, currency: alone.name }); used[i] = true; costAt.push(i); out.flags.push('the cost in ' + alone.name + ' was not read'); continue; }
        if (i === lead) continue;
        // A row under the lead line that gave nothing: a cost row OCR garbled, when it starts where the cost rows do
        // (within 4 of the lead line's heights of its left edge; his rows start about 2 in, after the icon). Text
        // further aside (the vendor's list beside a panel) is not the panel's.
        if (buttons >= 0) { if (rs[i].text.replace(/[^A-Za-z0-9]/g, '').length >= 2 && Math.abs(rs[i].x - rs[lead].x) <= 4 * rs[lead].h) { incomplete = true; out.flags.push('a cost row was not read'); } continue; }
        if (out.costs.length || out.missing.length) break;
      }
      if (buttons < 0 && (out.costs.length || out.missing.length)) { incomplete = true; out.flags.push('the buttons were not read: the costs may be incomplete'); }
      if (costAt.length && ctx.panel === 'left') {   // the spacing is the left panel's; the centre one's is not known
        const unit = rs[lead].h, tops = [rs[lead].y].concat(costAt.filter(function (i) { return i !== lead; }).map(function (i) { return rs[i].y; }));
        let gap = false;
        for (let k = 1; k < tops.length; k++) if (tops[k] - tops[k - 1] > 2.6 * unit) gap = true;
        if (buttons >= 0 && rs[buttons].y - tops[tops.length - 1] > 4.4 * unit) gap = true;
        if (gap) { incomplete = true; out.flags.push('a gap where a cost row may have been dropped'); }
      }
    }
    out.complete = lead >= 0 && !incomplete && out.costs.length > 0 && !out.missing.length;
    // Two rows of one currency: OCR read a line twice. Kept once.
    const seen = {}; out.costs = out.costs.filter(function (c) { if (!c.currency) return true; if (seen[c.currency]) return false; seen[c.currency] = 1; return true; });
    if (!out.costs.length && !out.missing.length) { out.noPrice = true; out.flags.push(lead < 0 ? 'price line not recognised' : 'no cost read'); }
    // The item: the best match among the other rows above the buttons (not the panel's own words, not a cost row).
    let best = null;
    for (let i = 0; i < (buttons >= 0 ? buttons : rs.length); i++) {
      if (used[i] || i === header || i === lead) continue;
      const t = rs[i].text;
      if (PANEL_WORDS.some(function (w) { return panelLike(t, w) >= 0.8; })) continue;
      const hit = itemRow(t, items);
      if (hit && (!best || hit.conf > best.conf)) best = hit;
    }
    if (best) best.from = 'screen';
    // (2026-12-23, the lead: boosters and packs had no name) No known name above the header: the shown title as it was
    // read ("5 x Kuva", "3 Day Affinity Booster"), marked as text only (conf 0, so the reading is unsure). The title
    // is the first plain line above the header, after the standing box when there is one.
    if (!best && !ctx.logItem) {
      let from = 0;
      for (let i = 0; i < top; i++) if (/^\s*[0-9][0-9 ,.]*\s*\/\s*[0-9][0-9 ,.]*\s*$/.test(rs[i].text)) from = i + 1;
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
    else if (best.conf < SURE) out.flags.push('item read loosely');
    out.uncertain = !best || best.conf < SURE || !out.costs.length || out.missing.length > 0 || lead < 0 || qty !== 1 || !out.complete ||
      out.flags.indexOf('the log and the screen name differ') >= 0 || out.costs.some(function (c) { return c.uncertain; });
    return out;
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

  const api = { parse: parse, rows: rows, number: number, costRow: costRow, itemRow: itemRow, prepare: prepare, weekOf: weekOf, CURRENCIES: CURRENCIES };
  global.PantheonVendorRead = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
