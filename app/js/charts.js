// Pantheon's small charts kit (plan 22, step 2): bars, stacked bars, score rings and sparklines as SVG, in the theme's
// colours, so every page's charts look alike. (The planners' radar is in planner-ui.js.)
// Rules kept here: series colours go in a fixed order and are never reused (a seventh part folds into "Other");
// numbers and names are written in the text colours, the mark beside them carries the colour; every mark says its
// value when pointed at; nothing is told by colour alone (a legend or a label names each part).
// PantheonCharts holds the arithmetic (shares, ring arcs, sparkline points) and the builders, which use main.js's el().
'use strict';

(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const SERIES = 6;                       // --ch-1 ... --ch-6 in pantheon.css
  const DAMAGE = ['Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Corrosive', 'Gas', 'Magnetic', 'Radiation', 'Viral', 'Void', 'Tau', 'True'];
  const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);

  // The colour of the n-th series (0-based): one of the six, in order; past them, the quiet "Other" colour.
  function seriesColour(i) { return i >= 0 && i < SERIES ? 'var(--ch-' + (i + 1) + ')' : 'var(--ch-other)'; }
  // A damage type's own colour (the one its icon wears), or null.
  function damageColour(type) { return DAMAGE.includes(type) ? 'var(--dmg-' + type + ')' : null; }

  // A number as a chart writes it: whole numbers plain, others to one decimal (two under 1), thousands grouped.
  function fmtValue(v, unit) {
    if (v == null || !isFinite(v)) return '—';
    const a = Math.abs(v), d = Number.isInteger(v) ? 0 : a < 1 ? 2 : 1;
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + (unit || '');
  }

  // Bars: each row's share of the longest (or of opts.max). Negative and missing values draw nothing.
  function barShares(rows, max) {
    const top = num(max) > 0 ? num(max) : Math.max(0, ...rows.map(r => num(r.value)));
    return rows.map(r => (top > 0 ? Math.max(0, Math.min(1, num(r.value) / top)) : 0));
  }
  // At most `keep` parts: the rest are added up as "Other" (colours are never reused for a seventh part).
  function foldOther(parts, keep) {
    const n = keep == null ? SERIES : keep, list = (parts || []).filter(p => p && num(p.value) > 0);
    if (list.length <= n) return list;
    const rest = list.slice(n - 1);
    return list.slice(0, n - 1).concat([{ label: 'Other', value: rest.reduce((s, p) => s + num(p.value), 0), other: true, folded: rest.length }]);
  }
  // A stacked bar's parts: [{ label, value, start, share (both 0-1 of the total), colour }].
  function stackShares(parts, total) {
    const list = foldOther(parts), sum = list.reduce((s, p) => s + num(p.value), 0), whole = num(total) > sum ? num(total) : sum;
    let at = 0;
    return list.map((p, i) => {
      const share = whole > 0 ? num(p.value) / whole : 0, start = at;
      at += share;
      return { label: p.label, value: num(p.value), start, share, colour: p.colour || (p.other ? seriesColour(-1) : seriesColour(i)), other: !!p.other };
    });
  }
  // A score ring's arc: { share (0-1), dash ("arc gap" for stroke-dasharray), length (the circle's) }.
  function ringArc(value, max, r) {
    const share = value == null || !isFinite(value) || !(max > 0) ? 0 : Math.max(0, Math.min(1, value / max)), length = 2 * Math.PI * r;
    return { share, length, dash: (share * length).toFixed(2) + ' ' + ((1 - share) * length + 0.01).toFixed(2) };
  }
  // A sparkline's points in a w x h box (pad px kept free all round): [[x, y]]; a flat line sits in the middle.
  function sparkPoints(values, w, h, pad) {
    const v = (values || []).filter(x => typeof x === 'number' && isFinite(x)), p = pad == null ? 3 : pad;
    if (!v.length) return [];
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo;
    return v.map((x, i) => [
      Math.round((v.length === 1 ? w / 2 : p + i * (w - 2 * p) / (v.length - 1)) * 100) / 100,
      Math.round((span ? h - p - (x - lo) / span * (h - 2 * p) : h / 2) * 100) / 100]);
  }

  function svg(tag, attrs, ...kids) {
    const n = document.createElementNS(NS, tag);
    // A style goes through the style object: the helper's content policy refuses style attributes (see main.js el()).
    for (const [k, v] of Object.entries(attrs || {})) { if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v); }
    for (const k of kids) if (k != null && k !== false) n.append(k);
    return n;
  }
  const tip = text => { const t = svg('title'); t.textContent = text; return t; };
  const swatch = colour => el('i', { class: 'ch-swatch', style: 'background:' + colour });

  // Horizontal bars, one per row. rows: [{ label, value, colour (optional; else the first series colour), text (the
  // value as words, optional), icon (a node before the label, optional) }]; opts: { max, unit }.
  function bars(rows, opts) {
    const o = opts || {}, shares = barShares(rows, o.max);
    const box = el('div', { class: 'ch ch-bars', role: 'table', 'aria-label': o.label || 'Bar chart' });
    rows.forEach((r, i) => {
      const text = r.text || fmtValue(r.value, o.unit), colour = r.colour || seriesColour(0);
      box.append(el('div', { class: 'ch-row', role: 'row' },
        el('span', { class: 'ch-label', role: 'cell' }, r.icon || null, r.label),
        el('span', { class: 'ch-track', role: 'presentation' }, svg('svg', { width: '100%', height: '12', 'aria-hidden': 'true' },
          svg('rect', { x: '0', y: '1', width: '100%', height: '10', rx: '4', class: 'ch-rail' }),
          shares[i] > 0 ? svg('rect', { x: '0', y: '1', width: (shares[i] * 100).toFixed(2) + '%', height: '10', rx: '4', style: 'fill:' + colour }, tip(r.label + ': ' + text)) : null)),
        el('b', { class: 'ch-value', role: 'cell' }, text)));
    });
    return box;
  }

  function stackSvg(parts, height) {
    const s = svg('svg', { width: '100%', height: String(height), 'aria-hidden': 'true' }, svg('rect', { x: '0', y: '0', width: '100%', height: String(height), rx: '4', class: 'ch-rail' }));
    // A 2 px gap of the surface between parts.
    parts.forEach((p, i) => { if (p.share > 0) s.append(svg('rect', { y: '0', height: String(height), rx: '3',
      style: 'x:calc(' + (p.start * 100).toFixed(3) + '% + ' + (i ? 1 : 0) + 'px);width:max(1px, calc(' + (p.share * 100).toFixed(3) + '% - ' + (i ? 2 : 1) + 'px));fill:' + p.colour }, tip(p.label + ': ' + fmtValue(p.value, p.unit) + ' (' + Math.round(p.share * 100) + '%)'))); });
    return s;
  }
  function legend(parts, unit) {
    return el('div', { class: 'ch-legend' }, ...parts.map(p => el('span', { class: 'ch-key' }, swatch(p.colour), el('span', {}, p.label), el('b', {}, fmtValue(p.value, unit)))));
  }
  // One bar split into parts, with a legend naming each. parts: [{ label, value, colour (optional) }];
  // opts: { total (when the parts do not fill the whole), unit }.
  function stackedBar(parts, opts) {
    const o = opts || {}, shares = stackShares(parts, o.total).map(p => Object.assign(p, { unit: o.unit }));
    return el('div', { class: 'ch ch-stack', role: 'img', 'aria-label': (o.label ? o.label + ': ' : '') + shares.map(p => p.label + ' ' + fmtValue(p.value, o.unit)).join(', ') }, stackSvg(shares, 14), legend(shares, o.unit));
  }
  // Several split bars on one scale, with one legend. rows: [{ label, parts: [{ label, value }] }]. A part keeps its
  // colour in every row (by its label, in the order first seen); opts: { unit }.
  function stackedBars(rows, opts) {
    const o = opts || {}, names = [];
    rows.forEach(r => (r.parts || []).forEach(p => { if (!names.includes(p.label)) names.push(p.label); }));
    const colourOf = name => seriesColour(names.indexOf(name) < SERIES ? names.indexOf(name) : -1);
    const totals = rows.map(r => (r.parts || []).reduce((s, p) => s + Math.max(0, num(p.value)), 0)), top = Math.max(0, ...totals);
    const box = el('div', { class: 'ch ch-bars ch-stacks', role: 'table', 'aria-label': o.label || 'Stacked bar chart' });
    // (a11y pass) A row's track is a cell that says each part's value: they were only in the picture's own tips, which a
    // screen reader does not reach (the row said its total alone).
    rows.forEach((r, i) => {
      let at = 0;
      const parts = (r.parts || []).filter(p => num(p.value) > 0).map(p => { const share = top ? num(p.value) / top : 0, start = at; at += share; return { label: p.label, value: num(p.value), start, share, colour: colourOf(p.label), unit: o.unit }; });
      box.append(el('div', { class: 'ch-row', role: 'row' }, el('span', { class: 'ch-label', role: 'cell' }, r.label), el('span', { class: 'ch-track', role: 'cell', 'aria-label': parts.map(p => p.label + ' ' + fmtValue(p.value, o.unit)).join(', ') || 'none', title: parts.map(p => p.label + ': ' + fmtValue(p.value, o.unit)).join('\n') || null }, stackSvg(parts, 12)), el('b', { class: 'ch-value', role: 'cell' }, fmtValue(totals[i], o.unit))));
    });
    box.append(el('div', { class: 'ch-legend' }, ...names.map(n => el('span', { class: 'ch-key' }, swatch(colourOf(n)), el('span', {}, n)))));
    return box;
  }

  // A score as a ring: the number in the middle, the ring filled to value / max, its name underneath.
  // opts: { label, size (px, 72), colour, digits, text (words in the middle instead of the number) }. A missing score
  // (null) is an empty ring with a dash.
  // (2026-12-19, display audit) The words in a ring's middle are set to fit inside it: "3h 11m" at the ring's own size
  // ran over the ring at either side ("er a mir" was all that showed of "under a minute"). A semibold figure is about
  // 0.58 of its size wide; never smaller than 10 px.
  function ringFont(text, size, r, w) {
    const inner = 2 * r - w - 4, n = Math.max(1, String(text).length);
    return Math.max(10, Math.min(Math.round(size * 0.3), Math.floor(inner / (n * 0.58))));
  }

  function scoreRing(value, max, opts) {
    const o = opts || {}, size = Number(o.size) || 72, top = max > 0 ? max : 10, w = Math.max(4, Math.round(size / 12)), r = (size - w) / 2 - 1, a = ringArc(value, top, r);
    const text = o.text != null ? String(o.text) : value == null || !isFinite(value) ? '—' : (o.digits != null ? value.toFixed(o.digits) : Number.isInteger(value) ? String(value) : value.toFixed(1));
    const ring = svg('svg', { width: String(size), height: String(size), viewBox: '0 0 ' + size + ' ' + size, 'aria-hidden': 'true' },
      svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': w, class: 'ch-ring-rail' }),
      a.share > 0 ? svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-dasharray': a.dash, transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')', style: 'stroke:' + (o.colour || seriesColour(0)) }) : null,
      svg('text', { x: size / 2, y: size / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': ringFont(text, size, r, w), class: 'ch-ring-text' }, text));
    return el('figure', { class: 'ch ch-ring', role: 'img', 'aria-label': (o.label ? o.label + ': ' : '') + (text === '—' ? 'no score' : text + ' out of ' + top) },
      ring, o.label ? el('figcaption', {}, o.label) : null);
  }

  // A small trend line for a row of text: the values left to right, a dot on the latest. opts: { width (80), height
  // (20), colour, label }.
  function sparkline(values, opts) {
    const o = opts || {}, w = Number(o.width) || 80, h = Number(o.height) || 20, pts = sparkPoints(values, w, h), colour = o.colour || seriesColour(0);
    const v = (values || []).filter(x => typeof x === 'number' && isFinite(x));
    const words = v.length ? (o.label ? o.label + ': ' : '') + 'from ' + fmtValue(v[0]) + ' to ' + fmtValue(v[v.length - 1]) + ' (low ' + fmtValue(Math.min(...v)) + ', high ' + fmtValue(Math.max(...v)) + ')' : 'no values';
    const s = svg('svg', { class: 'ch-spark', width: String(w), height: String(h), viewBox: '0 0 ' + w + ' ' + h, role: 'img', 'aria-label': words }, tip(words));
    if (pts.length > 1) s.append(svg('polyline', { points: pts.map(p => p.join(',')).join(' '), fill: 'none', 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', style: 'stroke:' + colour }));
    if (pts.length) s.append(svg('circle', { cx: pts[pts.length - 1][0], cy: pts[pts.length - 1][1], r: '2.5', style: 'fill:' + colour }));
    return s;
  }

  const api = { SERIES, seriesColour, damageColour, fmtValue, barShares, foldOther, stackShares, ringArc, ringFont, sparkPoints, bars, stackedBar, stackedBars, scoreRing, sparkline };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonCharts = api;
})();
