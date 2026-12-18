// Plan 54: Pantheon as a desktop. The pure parts of the window manager: the saved layout cleaned on read, where a new
// window goes, snapping to an edge, the stacking order, and cycling windows. Asked: "Make the whole thing a virtual
// desktop with windows, apps, settings, task bar, clock, notifications, start menu, etc.", "Desktop by default".
(function (global) {
  'use strict';

  const MIN_W = 360, MIN_H = 220, CASCADE = 28;
  const WALLPAPERS = ['theme', 'hill', 'grid', 'stars', 'none'];
  // The pages on the desktop at first: Home, the top row's pages, Muninn and Settings.
  const PINNED = ['home', 'hephaestus', 'athena', 'ganesha', 'kairos', 'lachesis', 'ebisu', 'muninn', 'settings'];

  const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  const okId = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(id);

  // A window kept inside the desktop area: at least its minimum size, no bigger than the area, its title bar on it.
  function clamp(r, area) {
    const w = Math.min(area.w, Math.max(MIN_W, r.w)), h = Math.min(area.h, Math.max(MIN_H, r.h));
    return { x: Math.min(area.w - Math.min(w, 120), Math.max(Math.min(0, area.w - w), r.x)), y: Math.min(area.h - 32, Math.max(0, r.y)), w, h };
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
    const bar = pinList(s.bar, known);
    return {
      windows, stack, pinned, bar,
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
    return JSON.stringify({ windows, stack: d.stack, pinned: d.pinned, bar: d.bar || [], wallpaper: d.wallpaper, clock24: d.clock24, taskbarTop: d.taskbarTop, toDo: d.toDo, opened: true });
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

  global.PantheonDesktop = { MIN_W, MIN_H, WALLPAPERS, PINNED, BAR_MAX, barPin, clamp, place, snap, toFront, cycle, clean, save, clockText, resets, month };
})(typeof window !== 'undefined' ? window : globalThis);
