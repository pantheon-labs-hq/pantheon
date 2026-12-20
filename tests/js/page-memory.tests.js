// Page memory (2026-12-18, after the stability pass): page state that kept a closed page's nodes. Hephaestus's
// forgeLoadout.tabs (and its benches' boxes, and forgeRecompute, a closure over the whole page) kept the last
// Hephaestus page after its window was closed; Bragi's vids.tabs kept the videos page. They are held weakly now
// (weakNodeFields, app/js/dom.js). With the browser's garbage collector open to the page (the suite starts it with
// --js-flags=--expose-gc) these tests close a page, collect, and check its nodes are gone; without it they check the
// fields are weak and that no other field of the state holds a node of the closed page. Made-up pages only.
'use strict';

(function (T) {
  const tick = () => new Promise(r => setTimeout(r, 0));
  // Collects until cond() holds, at most 20 times, each after the current job (a WeakRef keeps its node until the job
  // that read it ends). Two collections in a row let Bragi's page go in 19 runs of 20 (2026-12-19): a major collection,
  // asked for and waited on, until the page is gone. Gives whether cond() came to hold.
  const collect = async cond => {
    for (let i = 0; i < 20; i++) {
      await tick();
      await window.gc({ type: 'major', execution: 'async' });
      if (cond()) return true;
    }
    return false;
  };
  const canCollect = () => typeof window.gc === 'function';
  // Every node a state object reaches through its own data fields (not through a weak field), a few levels down.
  const strongNodes = (obj, depth, seen) => {
    const out = [];
    seen = seen || new Set();
    if (!obj || typeof obj !== 'object' || seen.has(obj) || depth < 0) return out;
    seen.add(obj);
    if (obj instanceof Node) { out.push(obj); return out; }
    for (const k of Object.getOwnPropertyNames(obj)) {
      const d = Object.getOwnPropertyDescriptor(obj, k);
      if (!d || !('value' in d)) continue;   // a weak field (a getter) holds nothing
      out.push(...strongNodes(d.value, depth - 1, seen));
    }
    return out;
  };
  const weak = (obj, name) => { const d = Object.getOwnPropertyDescriptor(obj, name); return !!d && typeof d.get === 'function' && !d.enumerable; };
  // Loads a page script into this page once (the Hephaestus files are not loaded by engine-tests.html).
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('could not load ' + src)); document.body.append(s); });

  T('Page memory: a weak node field gives its node while the page is up, null when cleared, and lets a closed page go', async () => {
    const state = weakNodeFields({ wrap: null, kept: 1 }, 'wrap');
    const problems = [];
    if (!weak(state, 'wrap') || state.wrap !== null || Object.keys(state).join() !== 'kept' || JSON.stringify(state) !== '{"kept":1}') problems.push('the field is not weak and hidden');
    const probe = (() => {
      const box = el('div', {}, el('section', {}, el('p', {}, 'A made-up page')));
      document.body.append(box);
      state.wrap = box.firstChild;
      if (state.wrap !== box.firstChild || !state.wrap.isConnected) problems.push('the node is not given back');
      const p = new WeakRef(box.querySelector('p'));
      box.remove();   // the window closed
      return p;
    })();
    if (canCollect()) {
      await collect(() => probe.deref() === undefined && state.wrap === null);
      if (probe.deref() !== undefined || state.wrap !== null) problems.push('the closed page is still held');
    }
    state.wrap = el('div', {}); state.wrap = null;
    if (state.wrap !== null) problems.push('cleared, it still gives a node');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('Page memory: Hephaestus\'s loadout screen, tab bar, page and every bench hold their nodes weakly, so a closed Hephaestus page is let go', async () => {
    for (const f of ['hephaestus.js', 'hephaestus-loadout.js', 'hephaestus-companion.js', 'hephaestus-operator.js', 'hephaestus-railjack.js']) {
      if (f === 'hephaestus.js' && typeof forgePage !== 'undefined') continue;
      await load('../../app/js/' + f);
    }
    const holders = { 'forgeLoadout.tabs': [forgeLoadout, 'tabs'], 'forgeLoadout.wrap': [forgeLoadout, 'wrap'], 'forgePage.root': [forgePage, 'root'],
      'companionForge.wrap': [companionForge, 'wrap'], 'vehicleForge.wrap': [vehicleForge, 'wrap'], 'operatorForge.wrap': [operatorForge, 'wrap'], 'railjackForge.wrap': [railjackForge, 'wrap'] };
    const problems = [];
    for (const [name, [obj, key]] of Object.entries(holders)) if (!weak(obj, key)) problems.push(name + ' is not weak');
    if (typeof forgeRecompute !== 'undefined') problems.push('forgeRecompute (a closure over the page) is still kept');
    // A made-up Hephaestus page: its tab bar with the page's recompute on it, the loadout screen and each bench's box
    // in it, as renderHephaestus and the benches leave them.
    let ran = 0;
    const probe = (() => {
      const page = el('div', { class: 'subtabs-wrap', 'data-page': 'hephaestus' });
      const box = el('div', {}, page);
      document.body.append(box);
      page.recompute = () => { ran++; };
      forgePage.root = page; forgeLoadout.tabs = page;
      for (const [name, [obj, key]] of Object.entries(holders)) if (key === 'wrap') { const n = el('section', { 'data-holder': name }); page.append(n); obj[key] = n; }
      if (typeof forgePickRamp === 'function' && typeof keepRampSeconds === 'function') { forgePickRamp(30); if (ran !== 1) problems.push('the page\'s recompute was not run'); }
      const p = new WeakRef(page.lastChild);
      box.remove();   // the window closed
      return p;
    })();
    for (const [name, [obj]] of Object.entries(holders)) if (strongNodes(obj, 3).length) problems.push(name.split('.')[0] + ' holds a node in another field');
    if (canCollect()) {
      await collect(() => probe.deref() === undefined && Object.values(holders).every(([obj, key]) => obj[key] === null));
      if (probe.deref() !== undefined) problems.push('the closed Hephaestus page is still held');
      for (const [name, [obj, key]] of Object.entries(holders)) if (obj[key] !== null) problems.push(name + ' still gives the closed page');
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('Page memory: Bragi\'s page, drawn and then closed, is let go: vids holds no node of it, only its tab bar, weakly', async () => {
    await Promise.all(window.PantheonTestPending.slice().map(p => p.catch(() => null)));   // Bragi's own tests share vids: after them
    const problems = [];
    if (!weak(vids, 'tabs')) problems.push('vids.tabs is not weak');
    const had = { api: window.api, current: window.current };
    const answer = { now: Date.UTC(2026, 11, 18), keySet: false, checks: 'on', job: null, nextAt: null, channels: [], videos: [], mine: {}, ownTags: [], creatorsHidden: [], creatorsOwn: [], icons: {}, damaged: '' };
    window.api = async () => JSON.parse(JSON.stringify(answer));
    window.current = 'home';   // not Bragi in front: its redraws draw nothing
    let probe = null, box = null;
    // Bragi's own tests leave their box (with the same element ids) on this page: out of the way while this one runs.
    const theirs = document.getElementById('videosTestBox'), theirPlace = theirs ? [theirs.parentNode, theirs.nextSibling] : null;
    if (theirs) theirs.remove();
    try {
      box = document.body.appendChild(el('div', { hidden: true }));
      box.replaceChildren(...renderVideos());
      if (vids.loading) await vids.loading;
      probe = (() => {
        if (!vids.tabs || !box.contains(vids.tabs)) problems.push('vids.tabs is not the page\'s tab bar');
        return new WeakRef(box.querySelector('.subtab-panel') || box.lastChild);
      })();
      box.remove(); box = null;   // the window closed
      const left = strongNodes(vids, 4).filter(n => !(vids.host && vids.host.node && vids.host.node.contains(n)));
      if (left.length) problems.push('vids holds ' + left.length + ' node(s) of the closed page');
      if (canCollect()) {
        await collect(() => probe.deref() === undefined && vids.tabs === null);
        if (probe.deref() !== undefined || vids.tabs !== null) problems.push('the closed videos page is still held');
      }
    } finally { window.api = had.api; if (had.current === undefined) delete window.current; else window.current = had.current; vids.data = null; vids.loading = null; if (box) box.remove(); if (theirs) theirPlace[0].insertBefore(theirs, theirPlace[1]); }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
