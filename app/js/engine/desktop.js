// Plan 54: Pantheon as a desktop. The pure parts of the window manager: the saved layout cleaned on read, where a new
// window goes, snapping to an edge, the stacking order, and cycling windows. Asked: "Make the whole thing a virtual
// desktop with windows, apps, settings, task bar, clock, notifications, start menu, etc.", "Desktop by default".
(function (global) {
  'use strict';

  const MIN_W = 360, MIN_H = 220, CASCADE = 28;
  const WALLPAPERS = ['theme', 'hill', 'grid', 'stars', 'none'];
  // The pages on the desktop at first: Home, the top row's pages, Muninn, the site browser and Settings.
  const PINNED = ['home', 'hephaestus', 'athena', 'ganesha', 'kairos', 'lachesis', 'ebisu', 'muninn', 'sites', 'settings'];
  // (2026-12-19) Pages added after a desktop was saved, put on it once as an icon (the site browser, asked for "a desktop
  // icon"). A page in this list that the player takes off stays off: the layout remembers it was offered.
  const OFFERED = ['sites'];

  const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  const okId = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(id);

  // (2026-12-18, the owner: "windows need to be resizable by dragging edges and corners") The smallest a page's window
  // is sized to: the default, or more for a page whose parts need room side by side. Never more than the desktop.
  const MIN_BY_PAGE = { home: [420, 280], hephaestus: [520, 320], ganesha: [440, 260], settings: [420, 260] };
  function minFor(id, area) {
    const m = MIN_BY_PAGE[id] || [MIN_W, MIN_H];
    return { w: area ? Math.min(area.w, m[0]) : m[0], h: area ? Math.min(area.h, m[1]) : m[1] };
  }
  const minOf = (min, area) => ({ w: Math.min(area.w, min && min.w ? min.w : MIN_W), h: Math.min(area.h, min && min.h ? min.h : MIN_H) });

  // A window kept inside the desktop area: at least its minimum size, no bigger than the area, its title bar on it
  // (never above the top, and at least 120 px of it across). While it is moved, and when it is let go.
  function clamp(r, area, min) {
    const m = minOf(min, area);
    const w = Math.min(area.w, Math.max(m.w, r.w)), h = Math.min(area.h, Math.max(m.h, r.h));
    return { x: Math.min(area.w - Math.min(w, 120), Math.max(Math.min(0, area.w - w), r.x)), y: Math.max(0, Math.min(area.h - 32, r.y)), w, h };
  }

  // (2026-12-18, the owner: "the bottom of a window needs to be recoverable if the vertical dimension of the window
  // exceeds the vertical dimension of Pantheon") Where a window settles when it opens, comes back from maximised, or
  // the desktop changes size (Pantheon's own window resized, the taskbar moved): as clamp, and its bottom on the
  // desktop too (a window is never taller than the desktop; its page scrolls inside). One left mostly off a side (a
  // bigger screen last time) comes back whole.
  function settle(r, area, min) {
    const c = clamp(r, area, min);
    c.y = Math.max(0, Math.min(c.y, area.h - c.h));
    const seen = Math.min(area.w, c.x + c.w) - Math.max(0, c.x);
    if (seen < c.w / 2) c.x = Math.max(0, Math.min(c.x, area.w - c.w));
    return c;
  }
  // "Fit to screen": all of the window on the desktop.
  function fit(r, area, min) {
    const c = clamp(r, area, min);
    return { x: Math.max(0, Math.min(c.x, area.w - c.w)), y: Math.max(0, Math.min(c.y, area.h - c.h)), w: c.w, h: c.h };
  }
  // Whether a window is all on the desktop (else "Fit to screen" is offered on its title bar's menu).
  function fits(r, area) { return r.x >= 0 && r.y >= 0 && r.x + r.w <= area.w && r.y + r.h <= area.h; }

  // ---- Sizing by the edges and corners ----
  // The hit zones: a band 6 px wide on each edge (4 px outside the window's frame, 2 px on it, so the page's own
  // scrollbar and the title bar's buttons keep their room), and a 10 px square at each corner. As boxes for the page
  // (left, top, right, bottom, width, height in px from the window's sides; null = not set), with the cursor.
  const ZONE = { out: 4, in: 2, corner: 10 };
  const CURSORS = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };
  const EDGES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
  function handles(zone) {
    const z = zone || ZONE, band = z.out + z.in, rest = z.corner - z.out;
    const box = (left, top, right, bottom, width, height) => ({ left, top, right, bottom, width, height });
    const at = {
      n: box(rest, -z.out, rest, null, null, band), s: box(rest, null, rest, -z.out, null, band),
      w: box(-z.out, rest, null, rest, band, null), e: box(null, rest, -z.out, rest, band, null),
      nw: box(-z.out, -z.out, null, null, z.corner, z.corner), ne: box(null, -z.out, -z.out, null, z.corner, z.corner),
      sw: box(-z.out, null, null, -z.out, z.corner, z.corner), se: box(null, null, -z.out, -z.out, z.corner, z.corner)
    };
    return EDGES.map(edge => Object.assign({ edge, cursor: CURSORS[edge] }, at[edge]));
  }
  // The edge or corner a point is on (x, y from the window's top left corner, may be outside it; w, h its size), or ''.
  function edgeAt(x, y, w, h, zone) {
    const z = zone || ZONE, c = z.corner - z.out;
    if (x < -z.out || y < -z.out || x >= w + z.out || y >= h + z.out) return '';
    const left = x < c, right = x >= w - c, top = y < c, bottom = y >= h - c;
    if (top && left) return 'nw'; if (top && right) return 'ne'; if (bottom && left) return 'sw'; if (bottom && right) return 'se';
    if (y < z.in) return 'n'; if (y >= h - z.in) return 's'; if (x < z.in) return 'w'; if (x >= w - z.in) return 'e';
    return '';
  }
  // A window sized from an edge or corner (start: its place when the drag began; dx, dy: how far the pointer moved):
  // the far side stays put, never below its minimum size, never past the desktop's sides (one already past keeps
  // where it was).
  function resize(start, edge, dx, dy, area, min) {
    const m = minOf(min, area);
    let l = start.x, t = start.y, r = start.x + start.w, b = start.y + start.h;
    if (edge.indexOf('w') >= 0) l = Math.max(Math.min(0, start.x), Math.min(r - m.w, l + dx));
    if (edge.indexOf('e') >= 0) r = Math.min(Math.max(area.w, start.x + start.w), Math.max(l + m.w, r + dx));
    if (edge.indexOf('n') >= 0) t = Math.max(0, Math.min(b - m.h, t + dy));
    if (edge.indexOf('s') >= 0) b = Math.min(Math.max(area.h, start.y + start.h), Math.max(t + m.h, b + dy));
    return { x: Math.round(l), y: Math.round(t), w: Math.round(r - l), h: Math.round(b - t) };
  }

  // Where a new window opens: two thirds of the area, cascaded from the windows already open.
  function place(open, area) {
    const w = Math.max(MIN_W, Math.round(area.w * 0.66)), h = Math.max(MIN_H, Math.round(area.h * 0.75));
    // Right of the desktop's icons (a column of about 110 px) when there is room.
    let x = Math.max(Math.min(120, area.w - w), Math.round((area.w - w) / 6)), y = 16;
    const taken = new Set((open || []).map(o => o.x + ',' + o.y));
    for (let i = 0; i < 20 && taken.has(x + ',' + y); i++) { x += CASCADE; y += CASCADE; if (x + w > area.w || y + h > area.h) { x = 8 + i * 4; y = 8; } }
    return clamp({ x, y, w, h }, area);
  }

  // A window let go at the pointer: at the top edge it fills the area, at a side it takes that half; else null.
  function snap(pointer, area, edge) {
    const e = edge || 6;
    if (pointer.y <= e) return { x: 0, y: 0, w: area.w, h: area.h, max: true };
    if (pointer.x <= e) return { x: 0, y: 0, w: Math.round(area.w / 2), h: area.h };
    if (pointer.x >= area.w - e) return { x: area.w - Math.round(area.w / 2), y: 0, w: Math.round(area.w / 2), h: area.h };
    return null;
  }

  // The stacking order, back to front: the window brought forward goes last.
  function toFront(stack, id) { return (stack || []).filter(s => s !== id).concat([id]); }

  // Ctrl+`: the next window back in the stack that is not minimised comes forward (the front one goes to the back).
  function cycle(stack, windows, back) {
    const shown = (stack || []).filter(id => windows[id] && !windows[id].min);
    if (shown.length < 2) return shown[shown.length - 1] || null;
    return back ? shown[shown.length - 2] : shown[0];
  }

  // The layout as saved (a JSON string in the helper's settings), cleaned: only known pages, numbers in range.
  function clean(text, pages) {
    let s = null;
    try { s = typeof text === 'string' && text ? JSON.parse(text) : text; } catch (e) { s = null; }
    if (!s || typeof s !== 'object') s = {};
    const known = id => okId(id) && (!pages || pages.indexOf(id) >= 0);
    const windows = {};
    for (const [id, w] of Object.entries(s.windows && typeof s.windows === 'object' ? s.windows : {})) {
      if (!known(id) || !w || typeof w !== 'object') continue;
      windows[id] = { x: num(w.x, -4000, 8000, 40), y: num(w.y, 0, 8000, 40), w: num(w.w, MIN_W, 8000, 900), h: num(w.h, MIN_H, 8000, 600), min: w.min === true, max: w.max === true };
      if (Object.keys(windows).length >= 40) break;
    }
    const stack = (Array.isArray(s.stack) ? s.stack : []).filter((id, i, a) => windows[id] && a.indexOf(id) === i);
    for (const id of Object.keys(windows)) if (stack.indexOf(id) < 0) stack.unshift(id);
    const pinned = Array.isArray(s.pinned) ? s.pinned.filter((id, i, a) => known(id) && a.indexOf(id) === i).slice(0, 60) : PINNED.filter(known);
    const offered = Array.isArray(s.offered) ? s.offered.filter(okId) : [];
    if (Array.isArray(s.pinned)) for (const id of OFFERED) if (offered.indexOf(id) < 0 && known(id) && pinned.indexOf(id) < 0 && pinned.length < 60) pinned.push(id);
    const bar = pinList(s.bar, known);
    return {
      windows, stack, pinned, bar, offered: OFFERED.filter(id => known(id) || offered.indexOf(id) >= 0),
      wallpaper: WALLPAPERS.indexOf(s.wallpaper) >= 0 ? s.wallpaper : 'theme',
      clock24: s.clock24 === true,
      taskbarTop: s.taskbarTop === true,
      toDo: s.toDo !== false,
      opened: s.opened === true
    };
  }

  // (Plan 54, left for later, built 2026-12-17) Pages pinned to the taskbar, shown left of the open windows: known
  // pages, each once, at most BAR_MAX; none at first. barPin puts a page on (at the end, or before the page `before`)
  // or takes it off.
  const BAR_MAX = 20;
  function pinList(list, known) { return Array.isArray(list) ? list.filter((id, i, a) => (known ? known(id) : okId(id)) && a.indexOf(id) === i).slice(0, BAR_MAX) : []; }
  function barPin(list, id, on, before) {
    const rest = (list || []).filter(x => x !== id);
    if (!on || !okId(id)) return rest;
    const at = before ? rest.indexOf(before) : -1;
    if (at >= 0) rest.splice(at, 0, id); else rest.push(id);
    return rest.slice(0, BAR_MAX);
  }

  // What is saved: the same shape, as short as it can be.
  function save(d) {
    const windows = {};
    for (const [id, w] of Object.entries(d.windows || {})) windows[id] = Object.assign({ x: Math.round(w.x), y: Math.round(w.y), w: Math.round(w.w), h: Math.round(w.h) }, w.min ? { min: true } : {}, w.max ? { max: true } : {});
    return JSON.stringify({ windows, stack: d.stack, pinned: d.pinned, bar: d.bar || [], offered: d.offered || [], wallpaper: d.wallpaper, clock24: d.clock24, taskbarTop: d.taskbarTop, toDo: d.toDo, opened: true });
  }

  // The clock: "21:05" or "9:05 PM"; the day and weekly resets (00:00 UTC; Monday for the week) in local time.
  function clockText(now, h24) {
    const d = new Date(now), h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0');
    return h24 ? String(h).padStart(2, '0') + ':' + m : ((h % 12) || 12) + ':' + m + (h < 12 ? ' AM' : ' PM');
  }
  function resets(now) {
    const d = new Date(now), day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
    const wd = d.getUTCDay(), week = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ((8 - wd) % 7 || 7));
    return { day, week };
  }

  // A month for the clock's calendar: weeks of days (Sunday first), null outside the month, today marked.
  function month(year, mon, now) {
    const first = new Date(year, mon, 1).getDay(), days = new Date(year, mon + 1, 0).getDate(), t = new Date(now);
    const cells = [];
    for (let i = 0; i < first; i++) cells.push(null);
    for (let d = 1; d <= days; d++) cells.push({ d, today: t.getFullYear() === year && t.getMonth() === mon && t.getDate() === d });
    while (cells.length % 7) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }

  global.PantheonDesktop = { MIN_W, MIN_H, MIN_BY_PAGE, ZONE, CURSORS, WALLPAPERS, PINNED, OFFERED, BAR_MAX, barPin, minFor, clamp, settle, fit, fits, handles, edgeAt, resize, place, snap, toFront, cycle, clean, save, clockText, resets, month };
})(typeof window !== 'undefined' ? window : globalThis);
