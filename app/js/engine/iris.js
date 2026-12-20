// (2026-12-19) Iris's view inside Pantheon: the pure parts. Asked: "I want the web page to exist inside of pantheon,
// but also have a button that pops it out like it currently is", then "I want it to be the same window as Iris".
// The pages themselves are web views of Pantheon's own window laid over a part of Iris's window
// (helper/Pantheon.Window.psm1); the page says when they may show and where. These are the rules it goes by: whether
// Iris holds the pages at all, whether they show now, the points it looks at to know nothing of the page covers that
// part, and the check of what the window sends back. No file or network access.
(function (global) {
  'use strict';

  const MAX_TABS = 20;
  const SETTLE_MS = 120;   // a part that moved shows again once it has stayed put this long

  // Whether Iris's view holds pages: the player chose "inside", Pantheon's own window can have it, the pages are not in
  // the separate window (or on their way there), and Iris's window is open (minimised counts as open).
  function wantOpen(s) {
    return !!(s && s.mode !== 'window' && s.inside && !s.popped && s.windowOpen);
  }

  // Whether the view shows now: open, its part drawn, Iris not minimised and in front, nothing of the page over it,
  // the page on screen, and the part not moving. Anything else shows the still picture (or nothing) in its place.
  function shouldShow(s) {
    return !!(s && s.open && s.hasView && !s.min && s.front && !s.overlap && s.docVisible && s.settled);
  }

  function settled(nowMs, stableAtMs) { return typeof nowMs === 'number' && typeof stableAtMs === 'number' && nowMs - stableAtMs >= SETTLE_MS; }

  function sameRect(a, b, tol) {
    const t = typeof tol === 'number' ? tol : 0.5;
    if (!a || !b) return false;
    return ['x', 'y', 'w', 'h'].every(k => typeof a[k] === 'number' && typeof b[k] === 'number' && Math.abs(a[k] - b[k]) <= t);
  }

  // The points looked at to know nothing covers the part: along each edge every edgeStep pixels (whatever reaches in
  // from outside crosses an edge: a menu, a window, a list), and a coarser grid inside (what opened in the middle).
  // 2 px in from the edges, so a point is on the part itself. At most about 400 points.
  function samplePoints(rect, edgeStep, innerStep) {
    if (!rect || !(rect.w > 4) || !(rect.h > 4)) return [];
    const es = Math.max(8, edgeStep || 32), is = Math.max(16, innerStep || 96);
    const x0 = rect.x + 2, y0 = rect.y + 2, x1 = rect.x + rect.w - 2, y1 = rect.y + rect.h - 2;
    const along = (a, b, step) => { const n = Math.max(1, Math.min(120, Math.ceil((b - a) / step))); const out = []; for (let i = 0; i <= n; i++) out.push(a + (b - a) * i / n); return out; };
    const pts = [];
    for (const x of along(x0, x1, es)) { pts.push([x, y0], [x, y1]); }
    for (const y of along(y0, y1, es)) { pts.push([x0, y], [x1, y]); }
    const xs = along(x0, x1, is), ys = along(y0, y1, is);
    for (let i = 1; i < xs.length - 1; i++) for (let j = 1; j < ys.length - 1; j++) pts.push([xs[i], ys[j]]);
    return pts.map(p => [Math.round(p[0]), Math.round(p[1])]);
  }

  // What Pantheon's window sends back, checked before it is drawn: the tabs (title, address, whether Back and Forward
  // can go), the chosen tab, the note, whether the note offers a link, and the state; or a still picture alone. Text is
  // cut to length and only drawn as text. Anything else: null.
  function cleanState(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1) return null;
    const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    if (typeof raw.shot === 'string') return { shot: /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(raw.shot) && raw.shot.length < 6e6 ? raw.shot : '' };
    const tabs = Array.isArray(raw.tabs) ? raw.tabs.slice(0, MAX_TABS).filter(t => t && typeof t === 'object').map(t => ({
      title: str(t.title, 200) || 'New tab',
      url: /^https:\/\//i.test(str(t.url, 2048)) ? str(t.url, 2048) : '',
      back: t.back === true, fwd: t.fwd === true, shield: cleanShield(t.shield) })) : [];
    const sel = Number.isInteger(raw.sel) && raw.sel >= 0 && raw.sel < tabs.length ? raw.sel : (tabs.length ? 0 : -1);
    return { tabs, sel, note: str(raw.note, 400), offer: raw.offer === true, open: raw.open === true, live: raw.live === true, loading: raw.loading === true, failed: str(raw.failed, 300) };
  }

  // (2026-12-19, ad blocking) A tab's shield as the window sends it: blocking ready, on for this page, how many were
  // blocked on it, its site, whether the player allows ads there. Anything odd reads as nothing blocked.
  function cleanShield(s) {
    const o = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
    const host = typeof o.host === 'string' && /^[a-z0-9.-]{1,253}$/.test(o.host) ? o.host : '';
    const n = Number.isInteger(o.n) && o.n >= 0 ? Math.min(o.n, 999999) : 0;
    return { ready: o.ready === true, on: o.on === true && !!host, n, host, allowed: o.allowed === true && !!host };
  }

  // The shield button's words and its longer title: what was blocked, or why nothing is. (Iris check, 2026-12-19: a
  // site said "ad blocker detected" with the shield at 0 or 1) WebView2 tells nothing of what its own strict tracking
  // prevention stops, so the count is Pantheon's own blocking only, and the title says so.
  function shieldLabel(sh) {
    const s = cleanShield(sh);
    if (!s.host) return { text: 'Shield', title: 'Ads and trackers: nothing to block on this page' };
    if (s.allowed) return { text: 'Ads allowed', title: 'You allow ads on ' + s.host + '. Click to change.' };
    if (!s.ready) return { text: 'Shield', title: 'Ad blocking is starting' };
    if (!s.on) return { text: 'Shield off', title: 'Ad blocking is off (Settings > Data and sites > Site browser)' };
    return { text: 'Shield ' + (s.n > 999 ? '999+' : String(s.n)), title: s.n + (s.n === 1 ? ' ad or tracker' : ' ads and trackers') + ' blocked on this page, plus anything blocked by Windows\' tracking prevention. Click for more.' };
  }

  // The chosen tab's place among the tabs that are carried to the separate window (those with an address).
  function popSel(tabs, sel) {
    const list = Array.isArray(tabs) ? tabs : [];
    if (!Number.isInteger(sel) || sel < 0 || sel >= list.length) return 0;
    let at = 0;
    for (let i = 0; i < sel; i++) if (list[i] && typeof list[i].url === 'string' && /^https:\/\//i.test(list[i].url)) at++;
    return list[sel] && /^https:\/\//i.test(String(list[sel].url || '')) ? Math.min(at, MAX_TABS - 1) : 0;
  }

  function tabLabel(title) { const t = String(title || 'New tab'); return t.length > 28 ? t.slice(0, 27) + '…' : t; }

  // The tabs' pages carried to the separate window: the shown addresses, home pages left out, 20 at most.
  function popUrls(tabs) { return (Array.isArray(tabs) ? tabs : []).map(t => t && t.url).filter(u => typeof u === 'string' && /^https:\/\//i.test(u)).slice(0, MAX_TABS); }

  global.PantheonIris = { wantOpen, shouldShow, settled, sameRect, samplePoints, cleanState, cleanShield, shieldLabel, popSel, tabLabel, popUrls, MAX_TABS, SETTLE_MS };
})(typeof window !== 'undefined' ? window : globalThis);
