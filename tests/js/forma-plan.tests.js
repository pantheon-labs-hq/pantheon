// (Wave G [56], 2026-12-18) Hephaestus's Forma planner on the page: the configs of your own copy as builds, your copy's
// slots as the starting point, mods moving to save Forma, and the slot table where a swap or a polarity is worked out
// again at once. The section's code is read from app/js/hephaestus.js and run here against a made-up account and
// made-up mods: no helper, no network. Sends nothing anywhere.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : null; };
  const src = read('/js/hephaestus.js') || '';
  const from = src.indexOf('// The Forma planner (plan 27 item 3'), to = src.indexOf("if (typeof clearPlace === 'function') clearPlace({\n  id: 'forma-plan'") >= 0
    ? src.indexOf("if (typeof clearPlace === 'function') clearPlace({\n  id: 'forma-plan'") : src.indexOf("if (typeof clearPlace === 'function') clearPlace({\r\n  id: 'forma-plan'");
  const code = from >= 0 && to > from ? src.slice(from, to) : '';
  const V = 'AP_ATTACK', D = 'AP_DEFENSE';
  // A made-up weapon and three made-up mods: two heavy ones with a polarity (30 drain, 15 on their own polarity) and a
  // light one with none (5).
  const W = { uniqueName: '/Lotus/Weapons/Test/Rifle', name: 'Test Rifle' };
  const mods = [{ uniqueName: '/Lotus/Upgrades/Test/HeavyV', name: 'Heavy V', polarity: V, baseDrain: 20, fusionLimit: 10 },
    { uniqueName: '/Lotus/Upgrades/Test/HeavyD', name: 'Heavy D', polarity: D, baseDrain: 20, fusionLimit: 10 },
    { uniqueName: '/Lotus/Upgrades/Test/Light', name: 'Light', polarity: '', baseDrain: 2, fusionLimit: 3 }];
  function world() {
    const byId = new Map([[W.uniqueName, W]]), modById = new Map(mods.map(m => [m.uniqueName, m]));
    const slot = (type, rank) => ({ type, rank });
    // Your copy: config A has the heavy mods on the copy's own Madurai and Vazarin slots (1 and 2); config B has them on
    // slots 3 and 4, with no polarity there: 30 + 30 + 5 = 65 of 60 as it is.
    const a = { id: 'aaaaaaaaaaaaaaaaaaaaaaaa', type: W.uniqueName, name: W.name, source: 'LongGuns', xp: 1, builds: [
      { config: 0, name: null, mods: [slot(mods[0].uniqueName, 10), slot(mods[1].uniqueName, 10), slot(mods[2].uniqueName, 3), null, null, null, null, null] },
      { config: 1, name: 'Second', mods: [null, null, slot(mods[2].uniqueName, 3), slot(mods[0].uniqueName, 10), slot(mods[1].uniqueName, 10), null, null, null] },
      { config: 2, name: null, mods: [null, null, null, null, null, null, null, null] }] };
    const S = {
      FORGE_SLOTS: 8, CONFIG_LETTERS: 'ABCDEFGH', forgeBuilds: [], frameBuilds: [], account: { arsenal: [a] }, el, PantheonCapacity: window.PantheonCapacity,
      PantheonPlanner: { takesValence: () => false }, forgeRecordId: x => x.type, clearSelection: () => null,
      weaponSlotPolarities: () => ({ mods: [V, D, '', '', '', '', '', ''], exilus: '', stance: '', from: 'account' })
    };
    const fns = new Function('S', 'with (S) { ' + code + '\nreturn { forgeFormaSection, forgeFormaPlan }; }')(new Proxy(S, { has: (t, k) => k in t }));
    return { fns, idx: { byId, modById, stanceById: new Map(), auraById: new Map() } };
  }

  T('Forma planner: your copy\'s configs are builds (an empty one left out), your copy\'s slots are where it starts, and with mods moving config B needs no Forma (one when they stay)', () => {
    if (!code) return false;
    const w = world(), P = w.fns.forgeFormaPlan;
    P.weapon = W.uniqueName;
    const box = w.fns.forgeFormaSection(w.idx);
    const opts = Array.from(box.querySelectorAll('select')[0].options).map(o => o.textContent), status = box.querySelector('[data-forma-count]');
    const moves = Array.from(box.querySelectorAll('[data-forma-moves]')).map(x => x.getAttribute('data-forma-moves'));
    const fromText = box.querySelectorAll('select')[1].selectedOptions[0].textContent;
    const movedText = box.textContent;
    P.move = false; P.tryKey = ''; P.redraw();
    const fixed = box.querySelector('[data-forma-count]').getAttribute('data-forma-count');
    return opts.includes('Test Rifle (2 builds)') && status.getAttribute('data-forma-count') === '0' && /with some mods moved/.test(status.textContent) && moves.join() === '0,2'
      && /Heavy V from slot 4 to slot 1/.test(movedText) && fromText === 'your Test Rifle (from your account)' && fixed === '1' && /1 Forma: slot (4|5) to/.test(box.textContent);
  });

  T('Forma planner\'s slot table: it starts from the plan, a swap of two mods is worked out again at once (over capacity, in red), a polarity picked counts as a Forma, and "Back to the plan" undoes both', () => {
    if (!code) return false;
    const w = world(), P = w.fns.forgeFormaPlan;
    P.weapon = W.uniqueName;
    const box = w.fns.forgeFormaSection(w.idx);
    const room = id => Number(box.querySelector('[data-forma-try="' + id + '"] [data-forma-room]').getAttribute('data-forma-room'));
    const before = [room('own:aaaaaaaaaaaaaaaaaaaaaaaa:0'), room('own:aaaaaaaaaaaaaaaaaaaaaaaa:1')];
    // Swap config A's first two mods: each now on the other's polarity, 30 x 1.25 = 38 each: 38 + 38 + 5 = 81 of 60.
    const row = () => box.querySelector('[data-forma-try="own:aaaaaaaaaaaaaaaaaaaaaaaa:0"]');
    row().querySelectorAll('.forma-mod')[0].click();
    row().querySelectorAll('.forma-mod')[1].click();
    const swapped = room('own:aaaaaaaaaaaaaaaaaaaaaaaa:0'), red = !!row().querySelector('.forma-over'), says = /1 build does not fit/.test(box.querySelector('.forma-try').textContent);
    const pick = box.querySelector('.forma-table select');
    pick.value = ''; pick.dispatchEvent(new Event('change'));
    const forma = box.querySelector('.forma-try').getAttribute('data-forma-try-forma');
    Array.from(box.querySelectorAll('.forma-try button')).find(b => /Back to the plan/.test(b.textContent)).click();
    return before.join() === '25,25' && swapped === -21 && red && says && forma === '1' && box.querySelector('.forma-try').getAttribute('data-forma-try-forma') === '0' && room('own:aaaaaaaaaaaaaaaaaaaaaaaa:0') === 25;
  });

  T('Forma planner: unticking "Use the configs of your own copies" leaves an item with no saved builds out', () => {
    if (!code) return false;
    const w = world(), P = w.fns.forgeFormaPlan;
    P.own = false;
    const box = w.fns.forgeFormaSection(w.idx);
    return box.querySelectorAll('select').length === 0 && /Save two or more builds/.test(box.textContent);
  });
})(window.PantheonTest);
