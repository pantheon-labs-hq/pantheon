// Iris's element hiding (2026-12-19, the owner: "Iris needs every method of blocking ads to be added"). Run by the
// site browser's web views in every page and frame of the player's listed sites as the document is created
// (AddScriptToExecuteOnDocumentCreatedAsync, helper/Pantheon.SiteBrowser.psm1); the helper puts the settings in place
// of /*IRIS-CFG*/null (PantheonAdFilter.cs, CosmeticJson): the lists' element-hiding rules for every site and for the
// listed sites, the exceptions, and the sites where the player allows ads.
// What it does: hides the elements those rules name, with one style sheet of its own (display: none); hides the
// empty boxes left where a blocked picture, frame or ad slot was; and hides the pictures, videos and frames that fail
// to load because they were blocked (from another site, or in a box named like an ad slot). Sends nothing, reads nothing of the page beyond class
// names and ids to pick rules, keeps nothing. Rules are only ever used as CSS selectors (a rule the browser cannot
// read is passed over alone). The window never reads anything back from it.
(function irisCosmetic(cfg, win) {
  'use strict';
  if (!cfg || typeof cfg !== 'object' || cfg.v !== 1 || !win || !win.document) return null;
  const doc = win.document;
  const host = String((win.location && win.location.hostname) || '').toLowerCase().replace(/\.$/, '');
  const under = (h, list) => Array.isArray(list) && list.some(a => typeof a === 'string' && a && (h === a || h.endsWith('.' + a)));
  const suffixes = h => { const out = []; let x = h; while (x) { out.push(x); const i = x.indexOf('.'); if (i < 0) break; x = x.slice(i + 1); } return out; };
  const entity = (h, key) => key.endsWith('.*') && ('.' + h + '.').indexOf('.' + key.slice(0, -2) + '.') >= 0;
  const KEY = '__pantheonIrisCosmetic';
  // Run again (new lists, a site allowed): the last run's sheet and watcher go first.
  const old = win[KEY];
  if (old && typeof old.stop === 'function') { try { old.stop(); } catch (e) { /* gone with its page */ } }
  if (!host || under(host, cfg.allow) || under(host, cfg.noAll)) return null;

  // The rules for this page: its site's own (its host and parent domains, and "site.*" names), less its exceptions.
  const not = new Set();
  const by = cfg.by && typeof cfg.by === 'object' ? cfg.by : {};
  const nb = cfg.not && typeof cfg.not === 'object' ? cfg.not : {};
  for (const k of Object.keys(nb)) if (suffixes(host).includes(k) || entity(host, k)) for (const s of nb[k] || []) not.add(s);
  const specific = [];
  for (const k of Object.keys(by)) if (suffixes(host).includes(k) || entity(host, k)) for (const s of by[k] || []) if (typeof s === 'string' && !not.has(s)) specific.push(s);
  const generic = !under(host, cfg.noGen);
  const cls = new Set(generic && Array.isArray(cfg.cls) ? cfg.cls : []);
  const ids = new Set(generic && Array.isArray(cfg.ids) ? cfg.ids : []);
  const other = generic && Array.isArray(cfg.gen2) ? cfg.gen2.filter(s => typeof s === 'string' && !not.has(s)) : [];

  const HIDE = '{display:none !important;}';
  let sheet = null;
  try { sheet = new win.CSSStyleSheet(); doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]; } catch (e) { sheet = null; }
  const used = new Set();
  const hiddenSelectors = [];
  // Rules in groups of 50 (one rule each when a group will not read: a bad selector costs only itself).
  function addRules(list) {
    const fresh = [...new Set(list)].filter(s => !used.has(s) && !not.has(s));
    for (const s of fresh) used.add(s);
    if (!sheet || !fresh.length) return;
    for (let i = 0; i < fresh.length; i += 50) {
      const group = fresh.slice(i, i + 50);
      try { sheet.insertRule(group.join(',') + HIDE, sheet.cssRules.length); hiddenSelectors.push(...group); }
      catch (e) { for (const s of group) { try { sheet.insertRule(s + HIDE, sheet.cssRules.length); hiddenSelectors.push(s); } catch (e2) { /* not a selector here */ } } }
    }
  }
  addRules(specific);
  addRules(other);

  // Generic rules naming one class or id: only those the page uses (looked for as elements come).
  function scan(root) {
    if (!cls.size && !ids.size) return;
    const found = [];
    const look = el => {
      if (el.id && ids.has(el.id) && !used.has('#' + el.id)) found.push('#' + el.id);
      const cl = el.classList;
      if (cl) for (let i = 0; i < cl.length; i++) if (cls.has(cl[i]) && !used.has('.' + cl[i])) found.push('.' + cl[i]);
    };
    if (root.nodeType === 1) look(root);
    if (root.querySelectorAll) { const all = root.querySelectorAll('[id],[class]'); for (let i = 0; i < all.length && i < 20000; i++) look(all[i]); }
    if (found.length) addRules(found.map(s => s.replace(/^([.#])(.*)$/, (m, a, b) => a + (win.CSS && win.CSS.escape ? win.CSS.escape(b) : b))));
  }

  // Empty boxes: a parent of what was hidden that holds nothing visible any more and is named like an ad slot.
  const SLOT = /(^|[^a-z])(ad|ads|adv|advert|advertisement|adslot|ad-slot|adunit|ad-unit|banner|sponsor|sponsored|promo|dfp|gpt|taboola|outbrain)([^a-z]|$)/i;
  function empty(el) {
    for (const c of el.children) { const cs = win.getComputedStyle(c); if (cs.display !== 'none' && cs.visibility !== 'hidden') return false; }
    return !(el.textContent || '').trim();
  }
  function fold(el) {
    let p = el && el.parentElement;
    for (let up = 0; p && up < 3; up++, p = p.parentElement) {
      if (p === doc.body || p === doc.documentElement) return;
      const name = (typeof p.className === 'string' ? p.className : '') + ' ' + (p.id || '');
      if (!SLOT.test(name) || !empty(p)) return;
      p.style.setProperty('display', 'none', 'important');
    }
  }
  function foldAll() {
    for (const s of hiddenSelectors.slice(0, 2000)) { let list = []; try { list = doc.querySelectorAll(s); } catch (e) { continue; } for (let i = 0; i < list.length && i < 50; i++) fold(list[i]); }
  }

  let timer = 0, pending = [];
  const observer = new win.MutationObserver(records => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) pending.push(n);
    if (!timer) timer = win.setTimeout(() => { timer = 0; const nodes = pending; pending = []; for (const n of nodes.slice(0, 500)) scan(n); foldAll(); }, 150);
  });
  function start() { if (doc.documentElement) { scan(doc.documentElement); foldAll(); observer.observe(doc.documentElement, { childList: true, subtree: true }); } }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();

  // Asked by the window with the addresses it blocked: the pictures, videos and frames that asked for them are hidden.
  function collapse(urls) {
    if (!Array.isArray(urls)) return 0;
    const want = new Set(urls.filter(u => typeof u === 'string').slice(0, 200));
    let n = 0;
    for (const el of doc.querySelectorAll('img,iframe,frame,video,audio,source,embed,object,picture')) {
      const src = el.currentSrc || el.src || el.data || '';
      if (src && want.has(src)) { const box = el.tagName === 'SOURCE' ? el.parentElement : el; box.style.setProperty('display', 'none', 'important'); fold(box); n++; }
    }
    return n;
  }
  // A picture, video or frame whose address the window blocked fails to load: one from another site, or in a box
  // named like an ad slot, is hidden and its empty box folded (the window never runs script in a page to ask).
  function failed(ev) {
    const el = ev && ev.target;
    if (!el || el === win || !el.tagName || !/^(IMG|IFRAME|VIDEO|AUDIO|EMBED|OBJECT|SOURCE)$/.test(el.tagName)) return;
    const box = el.tagName === 'SOURCE' ? el.parentElement : el;
    if (!box) return;
    let other = false;
    try { const u = new URL(el.currentSrc || el.src || el.data || '', doc.baseURI); other = u.hostname && u.hostname !== host && !u.hostname.endsWith('.' + host) && !host.endsWith('.' + u.hostname); } catch (e) { other = false; }
    const p = box.parentElement;
    const named = p && SLOT.test((typeof p.className === 'string' ? p.className : '') + ' ' + (p.id || ''));
    if (!other && !named) return;
    box.style.setProperty('display', 'none', 'important');
    fold(box);
  }
  doc.addEventListener('error', failed, true);
  const state = { stop() { doc.removeEventListener('error', failed, true); observer.disconnect(); if (timer) win.clearTimeout(timer); if (sheet) { try { doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(x => x !== sheet); } catch (e) { /* gone */ } } }, collapse, count: () => hiddenSelectors.length };
  try { Object.defineProperty(win, KEY, { value: state, configurable: true, enumerable: false, writable: false }); } catch (e) { /* the page took the name */ }
  return state;
})(/*IRIS-CFG*/null, typeof window !== 'undefined' ? window : null);
