// The drawing of fashion cards (the owner, 2026-12-28: "Make multiple layouts for fashionframe sharing. Some with everything
// in one card, some with multiple cards to make the fashion more visible, some with fancy and stylized layouts, some as
// simple cards, and every combination"). A layout says which pages there are and what stands where; a style says how it
// looks; a shape says how large it is. Every layout goes with every style and shape.
// Canvas only: nothing is read, kept or sent here. engine/fashion.js makes the sheet that is drawn; fashion-card.js is the
// window around it.
'use strict';

const FASHION_SIZES = { post: [1080, 1440, 'Post (3:4)'], story: [1080, 1920, 'Story (9:16)'], square: [1080, 1080, 'Square'], wide: [1920, 1080, 'Wide (16:9)'] };
const FASHION_STYLES = { clean: 'Clean', ornate: 'Stylized' };
// Every layout has a few arrangements ("multiple variations for every one"). pages(sheet) names the pictures one makes;
// "group:2" is the page of the sheet's third group of parts.
const FASHION_LAYOUTS = {
  card: { label: 'Everything on one card', kinds: {
    side: { label: 'Parts beside the figure', pages: () => ['cardSide'] },
    middle: { label: 'Figure in the middle', pages: () => ['cardMiddle'] },
    below: { label: 'Parts below the figure', pages: () => ['cardBelow'] } } },
  set: { label: 'Swipe set', kinds: {
    four: { label: 'Picture, close-ups, parts, colors', pages: () => ['posterLow', 'closeups', 'parts', 'colors'] },
    three: { label: 'Picture, close-ups, everything else', pages: () => ['posterCover', 'closeups', 'recipeList'] },
    groups: { label: 'Picture, then a card for each group of parts', pages: s => ['posterLow'].concat(s.groups.map((g, i) => 'group:' + i)) } } },
  poster: { label: 'Poster', kinds: {
    low: { label: 'Name below', pages: () => ['posterLow'] },
    cover: { label: 'Magazine cover: name behind the figure', pages: () => ['posterCover'] },
    side: { label: 'Name up the side', pages: () => ['posterSide'] } } },
  views: { label: 'Front and back', kinds: {
    full: { label: 'With parts and colors', pages: () => ['viewsFull'] },
    pair: { label: 'Only the two views', pages: () => ['viewsPair'] },
    inset: { label: 'Large front, small back', pages: () => ['viewsInset'] } } },
  recipe: { label: 'Recipe, no large picture', kinds: {
    list: { label: 'Parts, then colors', pages: () => ['recipeList'] },
    groups: { label: 'Each group with its own colors', pages: () => ['recipeGroups'] },
    colors: { label: 'Colors first', pages: () => ['recipeColors'] } } },
  squad: { label: 'Squad: two to four looks', kinds: {
    grid: { label: 'Same size', pages: () => ['squadGrid'] },
    columns: { label: 'Tall columns', pages: () => ['squadColumns'] },
    lead: { label: 'One large, the others small', pages: () => ['squadLead'] } } }
};
const fashionKind = o => { const l = FASHION_LAYOUTS[o.layout] || FASHION_LAYOUTS.card; return l.kinds[o.kind] || Object.values(l.kinds)[0]; };
const fashionPages = o => fashionKind(o).pages(o.sheet);
const FASHION_FACE = { title: '"Palatino Linotype", Palatino, Georgia, serif', words: '"Segoe UI", system-ui, sans-serif' };
const FASHION_INK = { text: '#F3EDE0', dim: '#A9B2CC', gold: '#C9A24A' };   // the official look's (themes.css)
const fashionRgb = (c, a) => 'rgba(' + c.join(',') + ',' + (a == null ? 1 : a) + ')';

// A picture made ready: { img, w, h, cut (it has a see-through background), box (the part that isn't see-through), at(y)
// (the figure's middle at a height, both as shares of the box) }.
function fashionReady(img) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = Math.min(1, 240 / Math.max(w, h)), sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, sw, sh);
  const d = g.getImageData(0, 0, sw, sh).data, seen = (x, y) => d[(y * sw + x) * 4 + 3] >= 24;
  let x0 = sw, y0 = sh, x1 = -1, y1 = -1, clear = 0;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    if (!seen(x, y)) { clear++; continue; }
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const cut = clear > sw * sh * 0.05 && x1 >= 0;
  if (!cut) return { img, w, h, cut, box: { x: 0, y: 0, w, h }, at: () => 0.5 };
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  // Half the figure on each side, over a band of a tenth of its height: a thin spear or bow hardly moves it.
  const at = share => {
    const from = Math.max(y0, Math.round(y0 + (share - 0.05) * bh)), to = Math.min(y1, Math.round(y0 + (share + 0.05) * bh)), cols = new Array(bw).fill(0);
    let all = 0;
    for (let y = from; y <= to; y++) for (let x = x0; x <= x1; x++) if (seen(x, y)) { cols[x - x0]++; all++; }
    for (let i = 0, sum = 0; i < bw; i++) { sum += cols[i]; if (all && sum >= all / 2) return i / bw; }
    return 0.5;
  };
  return { img, w, h, cut, box: { x: x0 / k, y: y0 / k, w: bw / k, h: bh / k }, at };
}

// The tools a page draws with. x: the canvas's context (already scaled), k: that scale.
function fashionPen(x, k, W, H, style, tone) {
  const I = FASHION_INK, fancy = style === 'ornate', P = { x, W, H, fancy, tone, wide: W > H, m: fancy ? 44 : 26, low: fancy ? 58 : 44, top: fancy ? 58 : 46 };   // m, low, top: what the edges keep free
  const night = a => fashionRgb(tone.night, a);
  P.words = (px, weight) => { x.font = (weight || 400) + ' ' + px + 'px ' + FASHION_FACE.words; };
  P.cut = (text, max) => { let t = String(text); if (x.measureText(t).width <= max) return t; while (t && x.measureText(t + '\u2026').width > max) t = t.slice(0, -1); return t.trimEnd() + '\u2026'; };
  // Smaller letters before a name is cut short.
  P.fit = (text, max, px, least, weight) => { let s = Math.round(px); P.words(s, weight); while (s > least && x.measureText(text).width > max) P.words(--s, weight); return P.cut(text, max); };
  P.shape = (cx, cy, r, sides) => { x.beginPath(); for (let i = 0; i < sides; i++) { const a = Math.PI * 2 * i / sides - Math.PI / 2; x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } x.closePath(); };
  // Metal for the stylized cards: the look's own light, gone pale.
  P.metal = (x0, y0, x1, y1) => { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, '#8A6A2C'); g.addColorStop(0.35, '#F7E3AE'); g.addColorStop(0.6, '#C9A24A'); g.addColorStop(1, '#F3D27A'); return g; };

  P.back = (gx, gy, reach) => {
    x.fillStyle = 'rgb(' + tone.night.join(',') + ')'; x.fillRect(0, 0, W, H);
    const light = x.createRadialGradient(gx, gy, 20, gx, gy, reach);
    light.addColorStop(0, fashionRgb(tone.glow, fancy ? 0.55 : 0.3)); light.addColorStop(0.5, fashionRgb(tone.glow, fancy ? 0.17 : 0.09)); light.addColorStop(1, fashionRgb(tone.glow, 0));
    x.fillStyle = light; x.fillRect(0, 0, W, H);
    if (!fancy) return;
    // Rays from behind the figure, and embers: always the same ones, so that a saved card looks as its preview.
    x.save(); x.translate(gx, gy);
    for (let i = 0; i < 22; i++) { x.rotate(Math.PI * 2 / 22); const g = x.createLinearGradient(0, 0, reach * 1.25, 0); g.addColorStop(0, fashionRgb(tone.glow, 0)); g.addColorStop(0.35, fashionRgb(tone.glow, i % 2 ? 0.1 : 0.05)); g.addColorStop(1, fashionRgb(tone.glow, 0)); x.fillStyle = g; x.beginPath(); x.moveTo(0, 0); x.lineTo(reach * 1.25, -reach * 0.055); x.lineTo(reach * 1.25, reach * 0.055); x.fill(); }
    x.strokeStyle = fashionRgb(tone.glow, 0.28); x.lineWidth = 2; for (const r of [0.62, 0.66]) { x.beginPath(); x.arc(0, 0, reach * r, 0, Math.PI * 2); x.stroke(); }
    x.restore();
    let seed = 7; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) { x.fillStyle = fashionRgb(tone.glow.map(v => Math.min(255, v + 90)), 0.12 + next() * 0.5); x.beginPath(); x.arc(next() * W, next() * H, 0.8 + next() * 2.4, 0, Math.PI * 2); x.fill(); }
  };
  // The figure in a box. see-through: standing in it; a whole picture: filling it (or the wider room given for it).
  // o: { zoom, dx, dy, room }
  P.figure = (pic, b, o) => {
    if (!pic) return;
    const z = (o && o.zoom) || 1, mx = ((o && o.dx) || 0) * W, my = ((o && o.dy) || 0) * H;
    if (!pic.cut) {
      const r = (o && o.room) || b, s = Math.max(r.w / pic.w, r.h / pic.h) * Math.max(1, z), w = pic.w * s, h = pic.h * s, hold = (at, size, room) => Math.min(0, Math.max(room - size, at));   // never an empty edge
      x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip();
      x.drawImage(pic.img, r.x + hold(b.x + b.w / 2 - r.x - w / 2 + mx, w, r.w), r.y + hold((r.h - h) / 2 + my, h, r.h), w, h); x.restore();
      return;
    }
    const c = pic.box, s = Math.min(b.w / c.w, b.h / c.h) * z, w = c.w * s, h = c.h * s, px = b.x + (b.w - w) / 2 + mx, py = b.y + (b.h - h) * 0.6 + my;   // a little below the middle of a taller box
    if (fancy && !(o && o.plain)) { x.save(); x.globalAlpha = 0.14; x.filter = 'blur(' + 8 * k + 'px)'; x.drawImage(pic.img, c.x, c.y, c.w, c.h, px + w * 0.1, py - h * 0.35, w * 1.9, h * 1.9); x.restore(); }
    // A floor of shade, so that it stands and doesn't float.
    x.save(); x.translate(px + w / 2, py + h - 6); x.scale(1, 0.09);
    const floor = x.createRadialGradient(0, 0, 10, 0, 0, w * 0.55); floor.addColorStop(0, 'rgba(0,0,0,0.75)'); floor.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = floor; x.beginPath(); x.arc(0, 0, w * 0.55, 0, Math.PI * 2); x.fill(); x.restore();
    x.save(); if (fancy) { x.shadowColor = fashionRgb(tone.glow, 0.45); x.shadowBlur = 40 * k; }
    x.drawImage(pic.img, c.x, c.y, c.w, c.h, px, py, w, h); x.restore();
  };
  P.shade = (x0, y0, x1, y1, a) => { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, night(0)); g.addColorStop(1, night(a)); x.fillStyle = g; x.fillRect(0, 0, W, H); };
  // The name, its size as large as the width lets it be. Returns the height below it.
  P.title = (sheet, name, b, px, o) => {
    const mid = o && o.center, tx = mid ? b.x + b.w / 2 : b.x, face = s => { x.font = (fancy ? '700 ' : '650 ') + s + 'px ' + (fancy ? FASHION_FACE.title : FASHION_FACE.words); };
    let y = b.y, size = px;
    x.textAlign = mid ? 'center' : 'left';
    if (!(o && o.bare)) { P.words(21, 600); x.fillStyle = I.gold; y += 21; x.fillText(MAIN_WORD(sheet) + ' fashion', tx, y); }
    const text = sheet.title, breaks = [...text.matchAll(/ /g)].map(m => [text.slice(0, m.index), text.slice(m.index + 1)]), widest = l => Math.max(...l.map(t => x.measureText(t).width));
    face(size);
    // A long name goes on two lines, broken at the space that leaves them most alike.
    const lines = !(o && o.one) && widest([text]) > b.w * 1.25 && breaks.length ? breaks.sort((p, q) => widest(p) - widest(q))[0] : [text];
    while (size > px * 0.5 && widest(lines) > b.w) face(--size);
    for (const t of lines) {
      y += size + 4; x.fillStyle = fancy ? P.metal(b.x, y - size, b.x + b.w * 0.8, y) : I.text;
      if (fancy) { x.save(); x.shadowColor = 'rgba(0,0,0,0.8)'; x.shadowBlur = 14 * k; }
      x.fillText(P.cut(t, b.w), tx, y); if (fancy) x.restore();
    }
    if (name) { y += 34; P.words(21); x.fillStyle = I.dim; x.fillText(P.cut('by ' + name, b.w), tx, y); }
    x.textAlign = 'left';
    y += 24;
    if (!(o && o.bare)) P.rule(mid ? tx - 90 : b.x, y, mid ? 180 : fancy ? b.w : 72, mid);
    return y + 22;
  };
  // A line under a title: plain, or with a diamond in it.
  P.rule = (rx, ry, w, mid) => {
    if (!fancy) { x.fillStyle = fashionRgb(tone.glow, 0.95); x.fillRect(rx, ry, w, 3); return; }
    const at = mid ? rx + w / 2 : rx + 8; x.fillStyle = P.metal(rx, ry, rx + w, ry);
    x.fillRect(rx, ry, w, 1.5); P.shape(at, ry + 1, 8, 4); x.fill();
  };
  // A part's picture in its frame.
  P.icon = (img, bx, by, s) => {
    const cx = bx + s / 2, cy = by + s / 2, path = () => { if (fancy) P.shape(cx, cy, s / 2, 6); else { x.beginPath(); x.roundRect(bx, by, s, s, s * 0.14); } };
    path(); x.fillStyle = fancy ? fashionRgb(tone.glow, 0.16) : 'rgba(255,255,255,0.08)'; x.fill();
    if (fancy) { x.strokeStyle = P.metal(bx, by, bx + s, by + s); x.lineWidth = 1.5; x.stroke(); }
    if (!img) return;
    const room = s * (fancy ? 0.78 : 0.96), f = Math.min(room / img.naturalWidth, room / img.naturalHeight), w = img.naturalWidth * f, h = img.naturalHeight * f;
    x.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  };
  // The parts in a box, in columns. icons: Map part id -> picture. most: the tallest a line may be.
  // way 'stack': narrow lists beside the figure, the name under its picture on two lines at most; 'stackRight' the same, to the right.
  P.parts = (rows, b, columns, icons, most, way) => {
    const per = Math.ceil(rows.length / columns) || 1, gap = 26, cw = (b.w - gap * (columns - 1)) / columns, step = Math.min(most || 76, b.h / per), s = Math.min(step - 7, 150, cw * 0.28), big = step / 76;
    if (way) {
      const right = way === 'stackRight', edge = right ? b.x + b.w : b.x, off = Math.max(0, (b.h - step * rows.length) / Math.max(1, rows.length)), pic = Math.min(64, step - 10);
      x.textAlign = right ? 'right' : 'left';
      rows.forEach((r, i) => {
        const mid = b.y + i * (step + off) + step / 2, tx = edge + (right ? -1 : 1) * (pic + 12), tw = b.w - pic - 12, size = Math.max(16, Math.min(24, 21 * big));
        P.icon(icons && icons.get(r.id), right ? edge - pic : edge, mid - pic / 2, pic);
        P.words(size, 600); const lines = P.lines(r.name, tw), top = mid - (lines.length * size * 1.12 + 18) / 2;
        P.words(16, 600); x.fillStyle = fancy ? I.gold : I.dim; x.fillText(P.cut(r.slot, tw), tx, top + 14);
        x.fillStyle = I.text; P.same(lines, tw, size, 13); lines.forEach((t, n) => x.fillText(P.cut(t, tw), tx, top + 18 + size * (n * 1.12 + 0.95)));
      });
      x.textAlign = 'left'; return;
    }
    rows.forEach((r, i) => {
      const px = b.x + Math.floor(i / per) * (cw + gap), mid = b.y + (i % per) * step + step / 2, tx = px + s + 14, tw = cw - s - 14, small = Math.max(14, Math.min(24, 17 * big)); let size = Math.max(17, Math.min(36, 23 * big));
      P.icon(icons && icons.get(r.id), px, mid - s / 2, s);
      P.words(step > 104 ? size : 15, 600); const two = step > 48 ? P.lines(r.name, tw) : [r.name], tight = two.length > 1 && step <= 104;   // two lines where there is room, or where one would be cut short
      if (tight) size = Math.min(size, step * 0.27); const up = (two.length - 1) * size * 0.56;
      P.words(Math.round(small), 600); x.fillStyle = fancy ? I.gold : I.dim; x.fillText(P.cut(r.slot, tw), tx, mid - small * 0.3 - up);
      x.fillStyle = I.text; P.same(two, tw, size, 14); two.forEach((t, n) => x.fillText(P.cut(t, tw), tx, mid + size * (0.88 + n * 1.12) - up));
    });
  };
  // Letters small enough for every line of a name, the same for all of them. Sets them, and returns their size.
  P.same = (lines, max, px, least) => { let s = Math.round(px); P.words(s, 600); while (s > least && lines.some(t => x.measureText(t).width > max)) P.words(--s, 600); return s; };
  // A name on one line, or on two broken where they are most alike. In the letters set at the time.
  P.lines = (text, max) => {
    if (x.measureText(text).width <= max) return [text];
    const breaks = [...text.matchAll(/ /g)].map(m => [text.slice(0, m.index), text.slice(m.index + 1)]), widest = l => Math.max(...l.map(t => x.measureText(t).width));
    return breaks.length ? breaks.sort((p, q) => widest(p) - widest(q))[0] : [text];
  };
  P.panel = b => {
    if (fancy) { x.strokeStyle = P.metal(b.x, b.y, b.x + b.w, b.y); x.fillStyle = night(0.62); x.lineWidth = 1.5; const c = 18; x.beginPath(); x.moveTo(b.x + c, b.y); x.lineTo(b.x + b.w - c, b.y); x.lineTo(b.x + b.w, b.y + c); x.lineTo(b.x + b.w, b.y + b.h - c); x.lineTo(b.x + b.w - c, b.y + b.h); x.lineTo(b.x + c, b.y + b.h); x.lineTo(b.x, b.y + b.h - c); x.lineTo(b.x, b.y + c); x.closePath(); x.fill(); x.stroke(); return; }
    x.fillStyle = 'rgba(255,255,255,0.05)'; x.beginPath(); x.roundRect(b.x, b.y, b.w, b.h, 12); x.fill();
  };
  // One color: a bar, or a slanted one.
  P.swatch = (c, bx, by, w, h) => {
    const slant = fancy ? Math.min(12, h * 0.35) : 0; x.beginPath();
    if (fancy) { x.moveTo(bx + slant, by); x.lineTo(bx + w, by); x.lineTo(bx + w - slant, by + h); x.lineTo(bx, by + h); x.closePath(); } else x.roundRect(bx, by, w, h, 5);
    if (c) { x.fillStyle = c.hex; x.fill(); }
    x.strokeStyle = fancy && c ? 'rgba(247,227,174,0.6)' : 'rgba(255,255,255,0.28)'; x.lineWidth = 1; if (!c) x.setLineDash([4, 4]); x.stroke(); x.setLineDash([]);
  };
  // One group's eight colors in a line, their places in the palettes below. Returns nothing; h is the whole height.
  P.colours = (g, bx, top, w, h, size) => {
    const cw = w / 8, code = Math.max(13, Math.round(18 * size)), pal = Math.max(11, Math.round(14 * size)), bar = h - code - pal - 14 * Math.max(0.7, size);
    if (!g.colours) { P.words(code); x.fillStyle = I.dim; x.fillText('Default colors', bx, top + bar / 2 + code * 0.4); return; }
    g.colours.forEach((c, i) => {
      const cx = bx + i * cw, sw = cw - 9;
      P.swatch(c, cx, top, sw, bar);
      x.fillStyle = c ? I.text : I.dim; x.fillText(P.fit(c ? c.code : 'Default', sw, code, 11, c ? 700 : 400), cx, top + bar + code + 1);
      if (c && c.palette) { x.fillStyle = I.dim; x.fillText(P.fit(c.palette, sw + 4, pal, 9), cx, top + bar + code + pal + 4); }
    });
  };
  P.slots = (bx, y, w, size) => { const cw = w / 8; PantheonLooks.SLOTS.forEach((s, i) => { x.fillStyle = fancy ? I.gold : I.dim; x.fillText(P.fit(s.label, cw - 8, Math.max(12, Math.round(16 * size)), 10, 600), bx + i * cw, y); }); };
  // The color board: a row for what the colors are on, a column for each of the game's eight.
  P.boardHeight = (sheet, rowH) => Math.round(sheet.groups.length * rowH + 44);
  P.board = (sheet, b, rowH) => {
    const pad = 18, size = Math.min(rowH / 82, b.w / 1000, 1.35), label = Math.min(180, b.w * 0.15), from = b.x + pad + label, w = b.w - pad * 2 - label;
    P.panel(b); P.slots(from, b.y + 27, w, size);
    let ls = Math.round(24 * size); P.words(ls, 600); while (ls > 13 && sheet.groups.some(g => x.measureText(g.label).width > label - 12)) P.words(--ls, 600);
    sheet.groups.forEach((g, n) => {
      const top = b.y + 38 + n * rowH, lx = b.x + pad, mid = top + Math.min(rowH * 0.3, 40);
      P.words(ls, 600); x.fillStyle = I.text; x.fillText(P.cut(g.label, label - 8), lx, mid);
      const held = g.key === 'attcol' ? ['Signa', 'Ephemera'].filter(s => g.rows.some(r => r.slot === s)) : [];
      if (held.length) { x.fillStyle = I.dim; x.fillText(P.fit('+ ' + held.join(', ').toLowerCase(), label - 10, ls * 0.72, 11), lx, mid + ls); }
      P.colours(g, from, top, w, rowH - 10, size);
    });
  };
  // A group of parts with its own colors under them, in a panel.
  P.groupLines = (g, columns) => Math.ceil(g.rows.length / columns);
  P.group = (g, b, columns, icons, o) => {
    const pad = 20, bare = o && o.bare, size = Math.min(1.2, b.w / 1000), head = bare ? 0 : 38, swatches = Math.min(b.h * 0.5, (o && o.swatches) || 104), slotsH = 26;
    if (!bare) { P.panel(b); x.fillStyle = fancy ? I.gold : I.text; x.fillText(P.fit(g.label, b.w - pad * 2, 25, 16, 700), b.x + pad, b.y + 32); }
    const w = b.w - pad * 2, partsH = b.h - head - swatches - slotsH - 14;
    if (g.rows.length) P.parts(g.rows, { x: b.x + pad, y: b.y + head, w, h: partsH }, columns, icons, (o && o.most) || 84);
    const top = b.y + b.h - swatches - 8;
    P.slots(b.x + pad, top - 9, w, size); P.colours(g, b.x + pad, top, w + 9, swatches, Math.max(0.8, size));
  };
  // A part of the picture in a box or a shape (the path already drawn): around a height of the figure, both as shares of it.
  P.look = (pic, b, at, share, o) => {
    if (!pic) return;
    const c = pic.box, h = c.h * share / ((o && o.zoom) || 1), w = h * b.w / b.h, sx = c.x + c.w * pic.at(at) - w / 2 - ((o && o.dx) || 0) * c.w * 0.5, sy = c.y + c.h * at - h / 2 - ((o && o.dy) || 0) * c.h * 0.5;
    x.drawImage(pic.img, sx, sy, w, h, b.x, b.y, b.w, b.h);
  };
  // The look's colors in one strip, each once, as many as fit.
  P.strip = (sheet, b, most) => {
    const seen = new Set(), list = [];
    for (const g of sheet.groups) for (const c of g.colours || []) if (c && !seen.has(c.hex)) { seen.add(c.hex); list.push(c); }
    const l = list.slice(0, most), up = b.h > b.w, step = (up ? b.h : b.w) / Math.max(1, l.length);
    l.forEach((c, i) => (up ? P.swatch(c, b.x, b.y + i * step, b.w, step - 6) : P.swatch(c, b.x + i * step, b.y, step - 6, b.h)));
  };
  // The top of a recipe: the item's own picture, or the head of the figure, and the title.
  P.head = (sheet, o, y, size) => {
    const bx = P.m + 18, cut = o.picture && o.picture.cut;
    if (cut) { x.save(); if (fancy) P.shape(bx + size / 2, y + size / 2, size / 2, 6); else { x.beginPath(); x.roundRect(bx, y, size, size, size * 0.14); } x.fillStyle = fashionRgb(tone.glow, 0.25); x.fill(); x.save(); x.clip(); P.look(o.picture, { x: bx, y, w: size, h: size }, 0.12, 0.3); x.restore(); if (fancy) { x.strokeStyle = P.metal(bx, y, bx + size, y + size); x.lineWidth = 2; x.stroke(); } x.restore(); }
    else P.icon(o.portrait && o.portrait.img, bx, y, size);
    const px = size > 140 ? 66 : 48, h = 21 + px + 4 + (o.name ? 34 : 0) + 24;
    P.title(sheet, o.name, { x: bx + size + 26, y: y + Math.max(0, (size - h) / 2), w: W - P.m * 2 - 62 - size }, px, { one: true });
  };
  // Front and back, side by side.
  P.pair = (o, area) => {
    [[o.front, 'Front'], [o.second, 'Back']].forEach(([pic, word], i) => {
      const b = { x: area.x + i * (area.w / 2 + 6), y: area.y, w: area.w / 2 - 6, h: area.h - 34 };
      if (!fancy) P.panel({ x: b.x, y: b.y - 8, w: b.w, h: area.h });
      if (pic) P.figure(pic, { x: b.x + 8, y: b.y, w: b.w - 16, h: b.h - 6 }, i ? { plain: true } : { zoom: o.zoom, dx: o.dx * 0.5, dy: o.dy * 0.5, plain: true });
      P.words(18, 600); x.fillStyle = I.gold; x.textAlign = 'center'; x.fillText(word, b.x + b.w / 2, area.y + area.h - 14); x.textAlign = 'left';
    });
  };
  // A squad's background and headline; returns its looks.
  P.squad = o => {
    P.back(W / 2, H * 0.45, Math.max(W, H) * 0.65);
    P.words(21, 600); x.textAlign = 'center'; x.fillStyle = I.gold; x.fillText(o.name ? 'Fashion by ' + o.name : 'Warframe fashion', W / 2, fancy ? 72 : 52); x.textAlign = 'left';
    return (o.looks && o.looks.length ? o.looks : [o]).slice(0, 4);
  };
  // One look of a squad in its own light. tall: the figure as tall as the box, cut off at its sides.
  P.member = (l, b, o, tall) => {
    const Q = fashionPen(x, k, W, H, style, PantheonFashion.tone(l.sheet)), pic = l.picture || l.portrait, r = { x: b.x + 14, y: b.y + 14, w: b.w - 28, h: b.h - 130 };
    Q.panel(b);
    x.save(); x.beginPath(); x.rect(b.x + 2, b.y + 2, b.w - 4, b.h - 4); x.clip();
    const g = x.createRadialGradient(b.x + b.w / 2, b.y + b.h * 0.4, 10, b.x + b.w / 2, b.y + b.h * 0.4, b.h * 0.6); g.addColorStop(0, fashionRgb(Q.tone.glow, 0.4)); g.addColorStop(1, fashionRgb(Q.tone.glow, 0)); x.fillStyle = g; x.fillRect(b.x, b.y, b.w, b.h);
    if (tall && pic && pic.cut) { const h = Math.min(r.h * 0.94, b.w * 4), w = pic.box.w * h / pic.box.h; Q.figure(pic, { x: b.x + b.w / 2 - w * pic.at(0.36), y: r.y + r.h - h, w, h }, { plain: true }); }
    else Q.figure(pic, r, { plain: true, room: { x: b.x, y: b.y, w: b.w, h: b.h - 60 } });
    const s = x.createLinearGradient(0, b.y + b.h - 220, 0, b.y + b.h - 90); s.addColorStop(0, fashionRgb(Q.tone.night, 0)); s.addColorStop(1, fashionRgb(Q.tone.night, 0.85)); x.fillStyle = s; x.fillRect(b.x, b.y + b.h - 220, b.w, 220);
    x.restore();
    Q.title(l.sheet, '', { x: b.x + 18, y: b.y + b.h - 112, w: b.w - 36 }, 40, { bare: true, one: true, center: fancy });
    Q.strip(l.sheet, { x: b.x + 18, y: b.y + b.h - 44, w: b.w - 30, h: 22 }, 8);
  };
  P.foot = (sheet, page, pages) => {
    P.words(16); x.fillStyle = I.dim; const m = fancy ? 46 : 26, y = H - (fancy ? 34 : 18);
    x.textAlign = 'right'; x.fillText('Made with Pantheon', W - m, y);
    x.textAlign = 'left'; if (pages > 1) x.fillText((page + 1) + ' of ' + pages, m, y); else if (sheet.left) x.fillText(PantheonFormat.plural(sheet.left, 'part') + ' not named here', m, y);
    if (!fancy) return;
    // The frame: two lines with cut corners, and a diamond in the middle of each side.
    x.strokeStyle = P.metal(0, 0, W, H);
    for (const [e, c, w] of [[14, 40, 2.5], [22, 36, 1]]) { x.lineWidth = w; x.beginPath(); x.moveTo(e + c, e); x.lineTo(W - e - c, e); x.lineTo(W - e, e + c); x.lineTo(W - e, H - e - c); x.lineTo(W - e - c, H - e); x.lineTo(e + c, H - e); x.lineTo(e, H - e - c); x.lineTo(e, e + c); x.closePath(); x.stroke(); }
    x.fillStyle = P.metal(0, 0, W, H); for (const [cx, cy] of [[W / 2, 18], [W / 2, H - 18], [18, H / 2], [W - 18, H / 2]]) { P.shape(cx, cy, 11, 4); x.fill(); }
  };
  return P;
}
const MAIN_WORD = sheet => PantheonFashion.MAIN[sheet.kind];
const fashionRows = sheet => sheet.groups.flatMap(g => g.rows);

// What stands where, a page each. P: the pen; o: fashionDraw's, with front: the picture, or the game's own of the item.
const FASHION_PAGES = {
  cardSide(P, o) {
    const { W, H, m, low, wide } = P, s = o.sheet, short = H <= 1080, rowH = short ? 66 : H > 1440 ? 104 : 82, rows = fashionRows(s);
    const boardH = P.boardHeight(s, rowH), split = wide ? 640 : short ? 500 : 668, board = { x: wide ? split : m, y: H - low - boardH, w: W - m - (wide ? split : m), h: boardH }, bottom = wide ? H - low : board.y - 16;
    const fig = { x: P.fancy ? 24 : 12, y: P.fancy ? 44 : 24, w: split - 36, h: bottom - (P.fancy ? 44 : 24) };
    P.back(split * 0.5, fig.y + fig.h * 0.45, fig.h * 0.75);
    P.figure(o.front, fig, Object.assign({}, o, { room: { x: 0, y: 0, w: wide ? split + 160 : W, h: wide ? H : board.y + 60 } }));
    P.shade(split - 150, 0, split + 90, 0, o.front && !o.front.cut ? 0.86 : 0.45); if (!wide) P.shade(0, board.y - 150, 0, board.y + 10, 0.94);
    const tx = split + 16, tw = W - m - 18 - tx, y = P.title(s, o.name, { x: tx, y: short ? 50 : 72, w: tw }, wide ? 60 : short ? 50 : 62);
    P.parts(rows, { x: tx, y, w: tw, h: board.y - 22 - y }, wide ? (rows.length > 8 ? 3 : 2) : 1, o.icons, H > 1440 ? 100 : 76);
    P.board(s, board, rowH);
  },
  // The figure between two lists.
  cardMiddle(P, o) {
    const { W, H, m, low, wide } = P, s = o.sheet, short = H <= 1080, rows = fashionRows(s), rowH = short ? 62 : H > 1440 ? 104 : 80, boardH = P.boardHeight(s, rowH), board = { x: wide ? W * 0.2 : m, y: H - low - boardH, w: wide ? W * 0.6 : W - m * 2, h: boardH };
    const side = wide ? 430 : 262, mid = { x: m + side - 20, w: W - (m + side - 20) * 2 }, cy = (board.y + 150) / 2;
    P.back(W / 2, cy, H * 0.55);
    const over = o.front && !o.front.cut;
    if (over) { P.figure(o.front, mid, Object.assign({}, o, { room: { x: 0, y: 0, w: W, h: board.y + 60 } })); P.shade(W * 0.62, 0, W, 0, 0.92); P.shade(W * 0.38, 0, 0, 0, 0.92); P.shade(0, 240, 0, 0, 0.9); P.shade(0, board.y - 120, 0, board.y + 10, 0.94); }
    const y = P.title(s, o.name, { x: m + 18, y: P.fancy ? 50 : 36, w: W - m * 2 - 36 }, short ? 58 : 72, { center: true, one: true });
    if (!over) P.figure(o.front, { x: mid.x, y: y + 4, w: mid.w, h: board.y - 18 - y }, o);
    const half = Math.ceil(rows.length / 2), top = y + 14, h = board.y - 26 - top;
    P.parts(rows.slice(0, half), { x: m + 6, y: top, w: side, h }, 1, o.icons, 118, 'stack');
    P.parts(rows.slice(half), { x: W - m - 6 - side, y: top, w: side, h }, 1, o.icons, 118, 'stackRight');
    P.board(s, board, rowH);
  },
  // A large figure across the card, everything else under it (beside it on a wide one).
  cardBelow(P, o) {
    const { W, H, m, low, wide } = P, s = o.sheet, rows = fashionRows(s), short = H <= 1080, rowH = short ? 58 : H > 1440 ? 92 : 74, boardH = P.boardHeight(s, rowH), columns = wide ? 2 : 3, per = Math.ceil(rows.length / columns), partsH = Math.min(per * (H > 1440 ? 74 : short ? 48 : 58), H * 0.3);
    const left = wide ? W * 0.5 : m, w = W - m - left, board = { x: left, y: H - low - boardH, w, h: boardH }, list = { x: left + 18, y: board.y - 18 - (wide ? board.y - 260 : partsH), w: w - 36, h: wide ? board.y - 260 : partsH };
    const fig = wide ? { x: m, y: 40, w: W * 0.5 - m * 2, h: H - 40 - low } : { x: m, y: 24, w: W - m * 2, h: list.y - 40 };
    P.back(fig.x + fig.w / 2, fig.y + fig.h * 0.45, fig.h);
    P.figure(o.front, fig, Object.assign({}, o, { room: wide ? { x: 0, y: 0, w: W * 0.58, h: H } : { x: 0, y: 0, w: W, h: list.y + 40 } }));
    if (wide) P.shade(W * 0.42, 0, W * 0.56, 0, 0.9); else P.shade(0, list.y - 190, 0, list.y + 10, 0.95);
    P.title(s, o.name, wide ? { x: left + 18, y: 50, w: w - 36 } : { x: m + 18, y: P.top, w: short ? W * 0.3 : W * 0.34 }, wide ? 72 : 64);
    P.parts(rows, list, columns, o.icons);
    P.board(s, board, rowH);
  },

  posterLow(P, o) {
    const { W, H, wide } = P, s = o.sheet, pad = P.fancy ? 70 : 54, b = { x: pad, y: P.fancy ? 50 : 30, w: W - pad * 2, h: H - (H <= 1080 ? 210 : 270) };
    P.back(W / 2, H * 0.42, Math.max(W, H) * 0.62);
    P.figure(o.front, b, Object.assign({}, o, { room: { x: 0, y: 0, w: W, h: H } }));
    P.shade(0, H * 0.62, 0, H - 120, 0.95);
    P.title(s, o.name, { x: pad, y: H - (H <= 1080 ? 244 : 262), w: W - pad * 2 }, H <= 1080 ? 84 : 104, { center: P.fancy, one: true, bare: true });
    P.strip(s, { x: pad, y: H - 92, w: W - pad * 2 + 6, h: 26 }, wide ? 24 : 16);
  },
  // The name as wide as the card, the figure standing in front of it.
  posterCover(P, o) {
    const { W, H, x } = P, s = o.sheet, pad = P.fancy ? 66 : 48, short = H <= 1080, full = o.front && !o.front.cut, room = { x: 0, y: 0, w: W, h: H };
    P.back(W / 2, H * 0.5, Math.max(W, H) * 0.62);
    if (full) { P.figure(o.front, room, Object.assign({}, o, { room })); P.shade(0, H * 0.4, 0, 0, 0.8); }
    P.words(22, 600); x.textAlign = 'center'; x.fillStyle = FASHION_INK.gold; x.fillText(MAIN_WORD(s) + ' fashion' + (o.name ? ' by ' + o.name : ''), W / 2, P.fancy ? 82 : 62);
    const face = n => { x.font = (P.fancy ? '700 ' : '800 ') + n + 'px ' + (P.fancy ? FASHION_FACE.title : FASHION_FACE.words); }, text = s.title.toUpperCase();
    let size = short ? 250 : 330; face(size); while (size > 60 && x.measureText(text).width > W - pad * 2) face(size -= 2);
    const base = (P.fancy ? 100 : 78) + size * 0.8;
    x.fillStyle = P.fancy ? P.metal(pad, base - size, W - pad, base) : FASHION_INK.text; x.fillText(P.cut(text, W - pad * 2), W / 2, base); x.textAlign = 'left';
    if (!full) P.figure(o.front, { x: pad, y: base - size * 0.42, w: W - pad * 2, h: H - 120 - base + size * 0.42 }, o);
    P.shade(0, H * 0.8, 0, H - 60, 0.9);
    P.strip(s, { x: pad, y: H - 98, w: W - pad * 2 + 6, h: 34 }, P.wide ? 24 : 16);
  },
  // The name turned up the left edge, the colors down the right one.
  posterSide(P, o) {
    const { W, H, x } = P, s = o.sheet, m = P.fancy ? 56 : 36, band = H <= 1080 ? 120 : 150, room = { x: 0, y: 0, w: W, h: H };
    P.back(W / 2, H * 0.45, Math.max(W, H) * 0.62);
    P.figure(o.front, { x: m + band, y: P.top, w: W - (m + band) * 2 + 40, h: H - P.top - P.low - 16 }, Object.assign({}, o, { room }));
    P.shade(m + band + 130, 0, m, 0, 0.85); P.shade(W - m - 180, 0, W - m, 0, 0.6);
    x.save(); x.translate(m + band - 34, H - P.low - 24); x.rotate(-Math.PI / 2);
    const face = n => { x.font = (P.fancy ? '700 ' : '800 ') + n + 'px ' + (P.fancy ? FASHION_FACE.title : FASHION_FACE.words); };
    let size = band; const long = H - P.low - P.top - 40; face(size); while (size > 40 && x.measureText(s.title).width > long) face(size -= 2);
    x.fillStyle = P.fancy ? P.metal(0, -size, long * 0.7, 0) : FASHION_INK.text; x.fillText(P.cut(s.title, long), 0, 0);
    P.words(22, 600); x.fillStyle = FASHION_INK.gold; x.fillText(MAIN_WORD(s) + ' fashion' + (o.name ? ' by ' + o.name : ''), 4, 34); x.restore();
    P.strip(s, { x: W - m - 44, y: P.top + 14, w: 44, h: H - P.top - P.low - 40 }, 14);
  },

  // Three looks into the picture, each beside the parts that are worn there.
  closeups(P, o) {
    const { W, H, x, wide } = P, s = o.sheet, rows = fashionRows(s), pad = P.fancy ? 64 : 48;
    P.back(W * 0.3, H * 0.45, Math.max(W, H) * 0.7);
    const top = P.title(s, '', { x: pad, y: P.fancy ? 60 : 50, w: W - pad * 2 }, 54, { one: true }), parts = [[0.1, ['Helmet', 'Head', 'Mask', 'Signa', 'Skin', 'Body']], [0.36, ['Chest', 'Shoulders', 'Left shoulder', 'Right shoulder', 'Front sigil', 'Back sigil', 'Sigil', 'Sigil, front and back', 'Emblem', 'Syandana', 'Back']], [0.8, null]], used = new Set();
    const room = H - top - 60, cell = wide ? (W - pad * 2) / 3 : room / 3, r = wide ? Math.min(cell * 0.42, room * 0.3) : Math.min(cell * 0.47, W * 0.26);
    parts.forEach(([at, slots], i) => {
      const mine = rows.filter(q => !used.has(q) && (!slots || slots.includes(q.slot))); mine.forEach(q => used.add(q));
      const flip = P.fancy && !wide && i === 1, cx = wide ? pad + cell * (i + 0.5) : flip ? W - pad - r : pad + r, cy = wide ? top + r + 10 : top + cell * (i + 0.5);
      x.save(); if (P.fancy) P.shape(cx, cy, r, 6); else { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); }
      x.fillStyle = fashionRgb(P.tone.glow, 0.22); x.fill(); x.save(); x.clip();
      P.look(o.front, { x: cx - r, y: cy - r, w: r * 2, h: r * 2 }, at, 0.33, o);
      x.restore(); x.lineWidth = P.fancy ? 4 : 3; x.strokeStyle = P.fancy ? P.metal(cx - r, cy - r, cx + r, cy + r) : fashionRgb(P.tone.glow, 0.9); x.stroke(); x.restore();
      const step = Math.min(H > 1440 ? 92 : 76, (wide ? H - 70 - cy - r - 16 : cell - 10) / Math.max(1, mine.length)), h = step * mine.length;
      P.parts(mine, wide ? { x: pad + cell * i + 10, y: cy + r + 16, w: cell - 20, h } : { x: flip ? pad : cx + r + 34, y: cy - h / 2, w: W - pad * 2 - r * 2 - 34, h }, 1, o.icons, step);
    });
  },
  parts(P, o) {
    const { W, H, wide } = P, s = o.sheet, pad = P.fancy ? 64 : 48, rows = fashionRows(s);
    P.back(W * 0.5, H * 0.5, Math.max(W, H) * 0.7);
    const y = P.title(s, '', { x: pad, y: P.fancy ? 60 : 50, w: W - pad * 2 }, 60, { one: true }) + 10;
    P.parts(rows, { x: pad, y, w: W - pad * 2, h: H - y - 80 }, wide ? 3 : 2, o.icons, 230);
  },
  colors(P, o) {
    const { W, H, m, wide } = P, s = o.sheet;
    P.back(W * 0.5, H * 0.4, Math.max(W, H) * 0.7);
    const y = P.title(s, '', { x: m + 18, y: P.fancy ? 60 : 50, w: W - m * 2 - 36 }, 60, { one: true }) + 10, rowH = Math.min(wide ? 200 : 330, (H - y - P.low - 54) / s.groups.length);
    P.board(s, { x: m, y, w: W - m * 2, h: P.boardHeight(s, rowH) }, rowH);
  },
  // One group of parts: a band of the picture, the parts and their colors.
  group(P, o, n) {
    const { W, H, x, m, wide } = P, s = o.sheet, g = s.groups[n] || s.groups[0], back = /syancol/.test(g.key) && o.second, pic = back || o.front, at = { pricol: 0.2, attcol: 0.42, syancol: 0.4, sigcol: 0.36 }[g.key] || 0.4;
    P.back(W * 0.5, H * 0.3, Math.max(W, H) * 0.7);
    const columns = g.rows.length > (H <= 1080 ? 2 : 3) ? 2 : 1, lines = P.groupLines(g, columns), sw = H <= 1080 && !wide ? 150 : 210, most = 120, need = Math.min(H * (H <= 1080 ? 0.5 : 0.46), lines * most + sw + 44), title = 100;
    const band = wide ? { x: m, y: P.top - 8, w: W * 0.42, h: H - P.top - P.low } : { x: m, y: P.top - 8, w: W - m * 2, h: H - P.top - P.low - need - title - 20 };
    P.panel(band); x.save(); x.beginPath(); x.rect(band.x + 3, band.y + 3, band.w - 6, band.h - 6); x.clip();
    const g2 = x.createRadialGradient(band.x + band.w / 2, band.y + band.h / 2, 10, band.x + band.w / 2, band.y + band.h / 2, band.w * 0.6); g2.addColorStop(0, fashionRgb(P.tone.glow, 0.45)); g2.addColorStop(1, fashionRgb(P.tone.glow, 0)); x.fillStyle = g2; x.fillRect(band.x, band.y, band.w, band.h);
    P.look(pic, band, at, Math.min(1.1, Math.max(0.46, (pic ? pic.box.w / pic.box.h : 1) * 0.95 * band.h / band.w)), back ? null : o); x.restore();
    const b = wide ? { x: band.x + band.w + 24, y: Math.max(P.top, (H - need - title) / 2), w: W - m * 2 - band.w - 24 } : { x: m, y: band.y + band.h + 14, w: W - m * 2 };
    const y = P.title({ title: g.label, kind: s.kind }, '', { x: b.x + 20, y: b.y, w: b.w - 40 }, 62, { one: true, bare: true }) - 6;
    P.words(22, 600); x.fillStyle = FASHION_INK.gold; x.textAlign = 'right'; x.fillText(P.cut(s.title, b.w * 0.5), b.x + b.w - 20, b.y + 56); x.textAlign = 'left';
    P.group(g, { x: b.x, y, w: b.w, h: need }, columns, o.icons, { bare: true, most, swatches: sw });
  },

  recipeList(P, o) {
    const { W, H, m, low, wide } = P, s = o.sheet, short = H <= 1080, rowH = short ? 74 : H > 1440 ? 120 : 96, h = P.boardHeight(s, rowH), top = H - low - h, rows = fashionRows(s), size = short ? 130 : 180, by = P.fancy ? 58 : 46;
    P.back(W * 0.5, H * 0.3, Math.max(W, H) * 0.7);
    P.head(s, o, by, size);
    const from = by + size + 18;
    P.parts(rows, { x: m + 18, y: from, w: W - m * 2 - 36, h: top - 24 - from }, wide ? 4 : short ? 3 : 2, o.icons, 140);
    P.board(s, { x: m, y: top, w: W - m * 2, h }, rowH);
  },
  // A panel for each group: its parts and, right under them, their colors.
  recipeGroups(P, o) {
    const { W, H, m, low, wide } = P, s = o.sheet, short = H <= 1080, size = short ? 130 : 150, by = P.fancy ? 58 : 40, from = by + size + 14, columns = wide ? 2 : short ? 3 : 2, gap = 12, across = wide ? 2 : 1;
    P.back(W * 0.5, H * 0.3, Math.max(W, H) * 0.7);
    P.head(s, o, by, size);
    // Wide: two columns of panels, filled so that both end up about as tall.
    const cols = Array.from({ length: across }, () => ({ list: [], lines: 0 })), cost = g => P.groupLines(g, columns) + (short ? 3.1 : 2.6);
    [...s.groups].sort((a, b) => (across > 1 ? cost(b) - cost(a) : 0)).forEach(g => { const c = cols.reduce((a, b) => (b.lines < a.lines ? b : a)); c.list.push(g); c.lines += cost(g); });
    const cw = (W - m * 2 - gap * (across - 1)) / across, room = H - low - from;
    cols.forEach((c, i) => {
      const unit = Math.min(short ? 74 : 92, (room - gap * (c.list.length - 1)) / Math.max(1, c.lines)); let y = from;
      for (const g of c.list) { const h = cost(g) * unit; P.group(g, { x: m + i * (cw + gap), y, w: cw, h }, columns, o.icons, { swatches: unit * (short ? 1.5 : 1.15), most: 92 }); y += h + gap; }
    });
  },
  // The board first and large, the parts below in small.
  recipeColors(P, o) {
    const { W, H, m, low, wide } = P, s = o.sheet, short = H <= 1080, rows = fashionRows(s), columns = wide ? 4 : 3, per = Math.ceil(rows.length / columns), partsH = per * (H > 1440 ? 92 : short ? 52 : 74), size = short ? 130 : 150, by = P.fancy ? 58 : 40, from = by + size + 14;
    P.back(W * 0.5, H * 0.4, Math.max(W, H) * 0.7);
    P.head(s, o, by, size);
    const rowH = Math.min(260, (H - low - partsH - 24 - from - 44) / s.groups.length), h = P.boardHeight(s, rowH);
    P.board(s, { x: m, y: from, w: W - m * 2, h }, rowH);
    P.parts(rows, { x: m + 18, y: from + h + 18, w: W - m * 2 - 36, h: partsH }, columns, o.icons, 92);
  },

  viewsFull(P, o) {
    const { W, H, m, low, wide } = P, s = o.sheet, rows = fashionRows(s), short = H <= 1080, rowH = short ? (wide ? 58 : 52) : 76, h = P.boardHeight(s, rowH), board = { x: wide ? W * 0.5 : m, y: H - low - h, w: wide ? W * 0.5 - m : W - m * 2, h };
    const columns = wide ? 2 : 3, per = Math.ceil(rows.length / columns), top = P.fancy ? 206 : 186, partH = wide ? 0 : Math.min(per * (H > 1440 ? 76 : short ? 42 : 60), H * 0.24), area = wide ? { x: m, y: 40, w: W * 0.5 - m - 20, h: H - 100 } : { x: m, y: top, w: W - m * 2, h: board.y - 30 - partH - top };
    P.back(area.x + area.w / 2, area.y + area.h * 0.45, area.h * 0.9);
    P.pair(o, area);
    const y = P.title(s, o.name, wide ? { x: W * 0.5 + 18, y: 50, w: W * 0.5 - m - 36 } : { x: m + 18, y: P.fancy ? 46 : 28, w: W - m * 2 - 36 }, 56, { one: true, center: P.fancy && !wide });
    P.parts(rows, wide ? { x: W * 0.5 + 18, y, w: W * 0.5 - m - 36, h: board.y - 20 - y } : { x: m + 18, y: area.y + area.h + 10, w: W - m * 2 - 36, h: partH }, columns, o.icons);
    P.board(s, board, rowH);
  },
  viewsPair(P, o) {
    const { W, H, m } = P, s = o.sheet, area = { x: m, y: P.top - 10, w: W - m * 2, h: H - P.top - (H <= 1080 ? 236 : 250) };
    P.back(W / 2, area.y + area.h * 0.45, Math.max(W, H) * 0.6);
    P.pair(o, area);
    P.title(s, o.name, { x: m + 18, y: H - (H <= 1080 ? 236 : 246), w: W - m * 2 - 36 }, H <= 1080 ? 76 : 96, { one: true, bare: true, center: P.fancy });
    P.strip(s, { x: m + 18, y: H - 92, w: W - m * 2 - 30, h: 26 }, P.wide ? 24 : 16);
  },
  // The front large, the back in a frame in the corner, the parts under it.
  viewsInset(P, o) {
    const { W, H, x, m, low, wide } = P, s = o.sheet, rows = fashionRows(s), short = H <= 1080, side = wide ? 720 : short ? 440 : 420, sx = W - m - side, strip = 26;
    const fig = { x: m, y: P.top - 20, w: sx - m - 10, h: H - P.top - low - 50 };
    P.back(fig.x + fig.w / 2, H * 0.42, H * 0.7);
    P.figure(o.front, fig, Object.assign({}, o, { room: { x: 0, y: 0, w: W, h: H } }));
    P.shade(sx - 170, 0, sx + 20, 0, o.front && !o.front.cut ? 0.88 : 0.3); P.shade(0, H - 200, 0, H - 90, 0.85);
    const y = P.title(s, o.name, { x: sx, y: P.top - 6, w: side }, short ? 52 : 62), box = { x: sx, y: y + 4, w: wide ? 300 : side, h: wide ? H - low - 60 - y : H * (short ? 0.3 : 0.32) };
    P.panel(box);
    x.save(); x.beginPath(); x.rect(box.x + 2, box.y + 2, box.w - 4, box.h - 4); x.clip();
    if (o.second) P.figure(o.second, { x: box.x + 12, y: box.y + 12, w: box.w - 24, h: box.h - 50 }, { plain: true, room: box });
    x.restore();
    P.words(18, 600); x.fillStyle = FASHION_INK.gold; x.textAlign = 'center'; x.fillText('Back', box.x + box.w / 2, box.y + box.h - 14); x.textAlign = 'left';
    const list = wide ? { x: sx + 320, y: box.y, w: side - 320, h: box.h } : { x: sx, y: box.y + box.h + 12, w: side, h: H - low - 66 - box.y - box.h };
    P.parts(rows, list, short && !wide && rows.length > 7 ? 2 : 1, o.icons, H > 1440 ? 84 : 72);
    P.strip(s, { x: m + 18, y: H - low - strip - 8, w: W - m * 2 - 30, h: strip }, wide ? 24 : 16);
  },

  // Squads: looks: [{ sheet, picture, portrait }], two to four.
  squadGrid(P, o) {
    const looks = P.squad(o), { W, H, m } = P, grid = !P.wide && looks.length > 2 && H < 1900, columns = grid ? 2 : P.wide ? looks.length : H < 1900 ? looks.length : looks.length > 3 ? 2 : 1, lines = Math.ceil(looks.length / columns), top = P.fancy ? 96 : 76, cw = (W - m * 2) / columns, ch = (H - top - 56) / lines;
    looks.forEach((l, i) => P.member(l, { x: m + (i % columns) * cw + 7, y: top + Math.floor(i / columns) * ch, w: cw - 14, h: ch - 14 }, o));
  },
  // Each look as tall as the card.
  squadColumns(P, o) {
    const looks = P.squad(o), { W, H, m } = P, top = P.fancy ? 96 : 76, cw = (W - m * 2) / looks.length;
    looks.forEach((l, i) => P.member(l, { x: m + i * cw + 3, y: top, w: cw - 6, h: H - top - 64 }, o, 'tall'));
  },
  squadLead(P, o) {
    const looks = P.squad(o), { W, H, m, wide } = P, top = P.fancy ? 96 : 76, rest = looks.slice(1), w = W - m * 2, h = H - top - 60, big = wide ? 0.46 : H <= 1080 ? 0.58 : 0.62;
    P.member(looks[0], wide || H <= 1080 ? { x: m + 7, y: top, w: w * big - 14, h } : { x: m + 7, y: top, w: w - 14, h: h * big - 12 }, o);
    rest.forEach((l, i) => {
      const n = rest.length;
      if (wide) P.member(l, { x: m + w * big + 7 + i * w * (1 - big) / n, y: top, w: w * (1 - big) / n - 14, h }, o);
      else if (H <= 1080) P.member(l, { x: m + w * big + 4, y: top + i * h / n, w: w * (1 - big) - 11, h: h / n - (i < n - 1 ? 12 : 0) }, o);
      else P.member(l, { x: m + 7 + i * w / n, y: top + h * big, w: w / n - 14, h: h * (1 - big) }, o);
    });
  }
};

// Draws one page. o: { sheet, layout, kind (its arrangement), page (its number), style, size, scale (2 for the saved picture),
// picture (fashionReady's), second (the back view), portrait (the game's picture of the item, used without a picture), icons,
// name, zoom, dx, dy, looks (squad: the other looks too) }.
function fashionDraw(canvas, o) {
  const [W, H] = FASHION_SIZES[o.size] || FASHION_SIZES.post, k = o.scale || 1, x = canvas.getContext('2d'), pages = fashionPages(o), page = Math.max(0, Math.min(o.page || 0, pages.length - 1)), [name, part] = pages[page].split(':');
  canvas.width = W * k; canvas.height = H * k;
  x.scale(k, k); x.imageSmoothingQuality = 'high'; x.textBaseline = 'alphabetic';
  const P = fashionPen(x, k, W, H, o.style, PantheonFashion.tone(o.sheet));
  FASHION_PAGES[name](P, Object.assign({ zoom: 1, dx: 0, dy: 0 }, o, { front: o.picture || o.portrait || null }), Number(part) || 0);
  P.foot(o.sheet, page, pages.length);
  return canvas;
}
