// Pantheon's node builder, used by every page script: el('div', { class, style, onclick, ...attributes }, ...children).
// It is its own file, loaded before everything else, so the engine test page loads the real one (main.js starts the
// app and cannot be loaded there), and so a stand-in page takes it from here.
'use strict';

// (2026-12-18, page speed pass) How long a page works in one go before it lets the browser draw and take clicks: long
// jobs (Athena, Thoth, the planners) run in slices of this many milliseconds. Under 50 ms a slice is not a "long task"
// (the browser's measure of a page that does not answer); the slices were 100 and 150 ms, each one a stall.
const WORK_SLICE_MS = 40;

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    // (2026-12-19, soak test) a class of null or undefined is no class: className = null wrote class="null" into the page
    // (the Spiral Forecast's ticks, a riven's rank stars).
    if (key === 'class') { if (value != null) node.className = value; }
    // The helper's content policy (style-src 'self') refuses a style attribute, silently: styles are set through the
    // style object, which it allows. Without this a card sized by a style (--mc-s) has no size and is not drawn.
    else if (key === 'style') node.style.cssText = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    // (An attribute with no value is left off: setAttribute would write the word "undefined" or "null" into the page.)
    else if (value != null) node.setAttribute(key, value);
  }
  for (const child of children) if (child != null && child !== false) node.append(child);   // null, undefined and false are "nothing here"
  return node;
}

// What a page's render function returns, ready to be put on the page: null, undefined and false mean "nothing here",
// as they do for el()'s children. replaceChildren() would write them out as the words "null" or "undefined" (s54:
// Home showed "null" under its heading whenever an account was loaded).
function pageNodes(nodes) {
  return (Array.isArray(nodes) ? nodes : [nodes]).filter(n => n != null && n !== false);
}

// (2026-12-18, page speed pass) A long list drawn a batch at a time into box: the first opts.first items (60) at
// once, then opts.step (60) more each time the end of what is drawn comes into view, so a list of hundreds of
// pictures draws and asks for only what is near the view. The end is a "Show more" button, which a keyboard or a
// screen reader can press too. opts.upTo (an index) is drawn at once, for a list opened at an item. A search draws
// the list again, from the start. Returns box. opts.keep (a key: the list and its search words): a list drawn again
// with the same key shows as many as it showed before (bug hunt 4: it fell back to 60 at every redraw).
// opts.moreIn (2026-12-19, polish pass 2): where the "Show more" button goes when box cannot hold it (a table's tbody).
const growListShown = new Map();
function growList(box, items, make, opts) {
  const o = opts || {}, step = o.step || 60, kept = o.keep ? growListShown.get(o.keep) || 0 : 0;
  const first = Math.max(o.first || 60, (o.upTo || 0) + 1, kept);
  let shown = 0, more = null;
  const watch = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(seen => { if (more && seen.some(e => e.isIntersecting)) add(step); }) : null;
  function add(n) {
    const end = Math.min(items.length, shown + n), batch = document.createDocumentFragment();
    for (let i = shown; i < end; i++) { const node = make(items[i], i); if (node) batch.append(node); }
    shown = end;
    if (o.keep) { growListShown.delete(o.keep); growListShown.set(o.keep, shown); if (growListShown.size > 200) growListShown.delete(growListShown.keys().next().value); }
    // (bug hunt 4) "Show more" pressed from the keyboard: the focus goes to the first item it added, not to the page's
    // start (the button it was on is taken away).
    const hadFocus = !!more && typeof document !== 'undefined' && document.activeElement === more, first = batch.firstChild;
    if (more) { if (watch) watch.unobserve(more); more.remove(); more = null; }
    box.append(batch);
    if (hadFocus && first && first.nodeType === 1) {
      const go = first.matches('a[href],button,input,select,textarea,[tabindex]') ? first : first.querySelector('a[href],button,input,select,textarea,[tabindex]');
      if (go) go.focus(); else { first.setAttribute('tabindex', '-1'); first.focus(); }
    }
    if (shown < items.length) {
      const left = items.length - shown;
      more = el('button', { class: 'btn btn-quiet grow-more', type: 'button', onclick: () => add(step) }, 'Show more (' + left.toLocaleString(PantheonFormat.locale()) + ' left)');
      (o.moreIn || box).append(more);
      if (watch) watch.observe(more);
    } else if (watch) watch.disconnect();
  }
  add(first);
  return box;
}

// (2026-12-18, page memory) Fields of a page's long-lived state that name one of the page's own nodes (a bench's box
// it redraws in place, the page's tab bar) hold it only weakly, as the picture retries do (pictures.js): the node
// while the page is up, and nothing that keeps it once its window is closed. A strong field kept the last drawing of
// a closed page, and every node of it (a node holds its parent), for as long as Pantheon ran. Reading the field gives
// the node, or null once it is gone; writing it takes a node or null. The fields are not enumerable: never copied or
// written out with the state. Returns obj.
function weakNodeFields(obj, ...names) {
  for (const name of names) {
    const had = obj[name];
    let ref = null;
    Object.defineProperty(obj, name, { configurable: true, enumerable: false,
      get: () => (ref && ref.deref()) || null,
      set: v => { ref = v && typeof v === 'object' ? new WeakRef(v) : null; } });
    obj[name] = had || null;
  }
  return obj;
}

// One request at a time per key (s48 audit): callers that ask while an answer is on its way share it, so a page drawn
// several times while it starts does not send the same request several times. fn returns a promise.
// (2026-12-20, start requests) opts.keepMs (5 s at most): a caller that asks that soon after the answer came gets the
// same answer without a request (the world view, asked by Kairos's checklist and the boosters at start, half a second
// apart). Only callers that pass it are kept for; a failed request is not kept.
const sharedInFlight = new Map();
const sharedKept = new Map();      // key -> { at, done }: only for keys a caller asked to keep (sharedKeepKeys)
const sharedKeepKeys = new Set();
const SHARED_KEEP_MAX_MS = 5000;
function shared(key, fn, opts) {
  const keepMs = opts && opts.keepMs > 0 ? Math.min(Number(opts.keepMs), SHARED_KEEP_MAX_MS) : 0;
  if (keepMs) {
    sharedKeepKeys.add(key);
    const k = sharedKept.get(key);
    if (k && Date.now() - k.at <= keepMs) return k.done;
  }
  if (!sharedInFlight.has(key)) {
    const done = Promise.resolve().then(fn);
    sharedInFlight.set(key, done.then(v => { if (sharedKeepKeys.has(key)) sharedKept.set(key, { at: Date.now(), done }); return v; },
      e => { sharedKept.delete(key); throw e; }).finally(() => sharedInFlight.delete(key)));
  }
  return sharedInFlight.get(key);
}

// (a11y pass) Whether motion is turned down: Pantheon's own setting (Settings, Look: "Reduced"), or Windows's reduced
// motion while the setting is "Follow Windows". One answer for every script (the CSS asks the same two questions).
function motionStill() {
  const m = document.documentElement.dataset.motion || 'auto';
  return m === 'reduced' || m === 'off' || (m === 'auto' && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}
