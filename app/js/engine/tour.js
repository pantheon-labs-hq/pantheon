// Pantheon engine: the tour guide's script and its rules (plan 59, the owner's idea of 2026-12-17: "Give the AI a tour
// guide mode that walks the user through the main parts of Pantheon"). Pure: the stops, which stop comes next when a
// stop's target is not on screen, the keys, where the guide's mark and speech box go, which voice may speak, and the
// choices kept between visits. It sends nothing anywhere and uses no AI (the tour is scripted, so it works with the
// local AI off). The page part is app/js/tour.js.
'use strict';

(function (global) {
  // Each stop: id, title, text (what the guide says), targets (selectors, the first one on screen is lit up; none =
  // a stop with nothing to light, always shown), page (opened first), menu (the Start menu is opened first), only
  // ('desktop' or 'pages': the layout it belongs to), pagesText (the words in the Pages layout, when they differ), ai
  // (shown only while Metis can be asked: by its built-in answers, on at first, or the local AI).
  const STOPS = [
    { id: 'welcome', title: 'Welcome', text: 'Hi. I\'ll show you the main parts of Pantheon. It takes about two minutes. Use Next and Back, or the arrow keys, and Esc to stop. The button in the corner turns my voice off and on.' },
    { id: 'desktop', only: 'desktop', targets: ['#deskArea'], title: 'Your desktop', text: 'This is your desktop. Every page opens in a window of its own. Drag a window by its title bar, size it from its corner, and drop it on an edge of the screen to fill half of it.' },
    { id: 'icons', only: 'desktop', targets: ['#deskIcons'], title: 'Desktop icons', text: 'These icons open your pages. Right-click an empty part of the desktop for its own options, such as the wallpaper.' },
    { id: 'taskbar', only: 'desktop', targets: ['.desk .taskbar'], title: 'The taskbar', text: 'The taskbar holds the pages pinned to it and your open windows. Click one to bring it to the front, or click it again to put it away.' },
    { id: 'tray', only: 'desktop', targets: ['#deskTray'], title: 'Clock and notifications', text: 'On the right are your notifications and the clock. Click the clock for a calendar of the game\'s resets and events.' },
    { id: 'start', targets: ['#menuButton'], title: 'Start', text: 'Start opens every page, sorted into groups, with a search box at the top.', pagesText: 'Go to finds any page, item, build or setting. Click it, or press Ctrl+K.' },
    { id: 'search', menu: true, targets: ['#goTo'], title: 'Search', text: 'Type here to find a page, a tab, an item, a build or a setting, then press Enter to go there. Ctrl+K opens this box from anywhere.' },
    { id: 'groups', menu: true, targets: ['#sideNav'], title: 'Every page', text: 'Under the box, every page sits in its group: Play, Build, Collect, Community and Reference. You can start this tour again from the bottom of this list.' },
    { id: 'row', only: 'pages', targets: ['#rail'], title: 'The sidebar', text: 'Every page is listed here by what it is for, one click away. The one you are on is marked.' },
    { id: 'live', targets: ['#worldTabs'], title: 'What is on now', text: 'These live chips show what is on in the game right now: events, alerts, invasions, fissures, the sortie and more, each with a count. Point at one or click it to see the list.' },
    { id: 'boosters', targets: ['#boosterButton'], title: 'Boosters', text: 'This shows your active boosters and how long each has left. Click it for the whole list.' },
    { id: 'home', page: 'home', targets: ['#main .home-grid', '#main'], title: 'Home', text: 'Home is your summary: what is done today and this week, the resets coming up, your goals and more. Click a part of it to open the page behind it.' },
    { id: 'arrange', page: 'home', targets: ['#main [data-ctl="arrange"]', '#main [data-ctl="done"]'], title: 'Arrange Home', text: 'Home is yours to arrange. Press Arrange, then drag a part, or move it with its handle and the arrow keys. Make it small, wide or tall, hide it, or add it back. Press Done when it looks right.' },
    { id: 'hephaestus', page: 'hephaestus', targets: ['#main .subtabs-wrap', '#main'], title: 'Build', text: 'Build, called Hephaestus, is where you build a weapon, a Warframe, a companion and more. These tabs switch between them, and the numbers change as you place mods.' },
    { id: 'athena', page: 'athena', targets: ['#main .subtabs-wrap', '#main'], title: 'Enemies', text: 'Enemies, called Athena, puts your builds against each enemy, to show which of them kills fastest.' },
    { id: 'ganesha', page: 'ganesha', targets: ['#main .subtabs-wrap', '#main'], title: 'Goals', text: 'Goals, called Ganesha: pick something you want, and it shows every part it takes, what it costs and where to get it.' },
    { id: 'ask', ai: true, page: 'ganesha', targets: ['#main .ask-about'], title: 'Ask about this', text: 'Cards like this one have an Ask about this button. It opens Cephalon Metis with the card\'s details, ready for your question.' },
    { id: 'kairos', page: 'kairos', targets: ['#main .subtabs-wrap', '#main'], title: 'World', text: 'World, called Kairos, shows what is on in the game now: fissures, the sortie, invasions, Baro and the open worlds\' day and night, and the game\'s weekly screens: Nightwave, the Dark Refractory, Archimedea and the Helminth.' },
    { id: 'ebisu', page: 'ebisu', targets: ['#main .subtabs-wrap', '#main'], title: 'Shops', text: 'Shops, called Ebisu, lists what each vendor and syndicate sells, and your standing with each.' },
    { id: 'lachesis', page: 'lachesis', targets: ['#main .subtabs-wrap', '#main'], title: 'Missions', text: 'Missions, called Lachesis, keeps the missions you played and what each one gave you.' },
    { id: 'muninn', page: 'muninn', targets: ['#main .subtabs-wrap', '#main'], title: 'Inventory', text: 'Inventory, called Muninn, shows everything you own. If Pantheon has not found your account yet, this is where you bring it in.' },
    { id: 'mimir', page: 'mimir', targets: ['#main .subtabs-wrap', '#main'], title: 'Look up', text: 'Look up, called M\u00edmir, finds any item in the game, with where it drops and its numbers.' },
    { id: 'settings', page: 'settings', targets: ['#main .subtabs-wrap', '#main'], title: 'Settings', text: 'Settings holds the themes, the text size, the desktop\'s options, updates and Cephalon Metis.' },
    { id: 'bye', title: 'That\'s the tour', text: 'That\'s the tour. I\'ll put things back as they were. You can take it again any time from the bottom of Go to, or of the Start menu on the desktop.' }
  ];

  const KEYS = { muted: 'pantheon.tour.muted', offer: 'pantheon.tour.offer', offerShown: 'pantheon.tour.offerShown' };
  // The first-run offer left unanswered is shown this many times, then counts as offered (bug hunt 3, BH3-017).
  const OFFER_TIMES = 3;

  // Whether a stop belongs to this layout ('desktop' or 'pages'), and to this state of the local AI (on or off).
  function fits(stop, layout, aiOn) { return (!stop.only || stop.only === (layout === 'desktop' ? 'desktop' : 'pages')) && (!stop.ai || !!aiOn); }

  // The words for a stop in this layout.
  function textFor(stop, layout) { return layout !== 'desktop' && stop.pagesText ? stop.pagesText : stop.text; }

  // From the stop at index from, the next one in direction dir (1 or -1) that fits the layout and the local AI's state
  // and whose target is on screen (here(stop) is true; a stop with no targets always is). Returns its index, or -1.
  function step(stops, from, dir, layout, here, aiOn) {
    for (let i = from + dir; i >= 0 && i < stops.length; i += dir) {
      const s = stops[i];
      if (!fits(s, layout, aiOn)) continue;
      if (!s.targets || !s.targets.length || here(s)) return i;
    }
    return -1;
  }

  // The key's meaning while the tour runs: Right = next, Left = back, Esc = end; other keys are left alone.
  function keyAction(key) { return key === 'ArrowRight' ? 'next' : key === 'ArrowLeft' ? 'back' : key === 'Escape' || key === 'Esc' ? 'end' : null; }

  // The tour's run: the stops, where it is, and what it calls. hooks: layout() -> 'desktop' | 'pages';
  // ai() -> true while the local AI is on (optional); prepare(stop) -> promise (opens the stop's page or the Start menu); here(stop) -> promise of true when its target is
  // on screen; draw(stop, index, info) where info = { first, last, number, count }; speak(text); hush(); finish().
  // Every call is guarded: a hook that throws ends nothing but its own step.
  function run(stops, hooks) {
    const R = { stops, at: -1, on: false, busy: null, skipped: new Set() };
    const safe = async (fn, ...a) => { try { return await fn(...a); } catch (e) { return undefined; } };
    // The stops shown in this layout, counted for "3 of 18". One skipped because its part was not there leaves the count
    // (it would jump from 11 to 13; bug hunt 3, BH3-018), and comes back into it if it is found later.
    const aiNow = () => { try { return !!(hooks.ai && hooks.ai()); } catch (e) { return false; } };
    const counted = () => stops.filter(s => fits(s, hooks.layout(), aiNow()) && !R.skipped.has(s));
    async function land(dir) {
      const layout = hooks.layout(), ai = aiNow();
      let from = R.at;
      for (;;) {
        const i = step(stops, from, dir, layout, () => true, ai);
        if (i < 0) return false;
        const s = stops[i];
        if (s.page || s.menu) await safe(hooks.prepare, s);
        const ok = !s.targets || !s.targets.length || await safe(hooks.here, s);
        if (!R.on) return false;
        if (ok) {
          R.skipped.delete(s);
          R.at = i;
          const list = counted();
          const info = { first: step(stops, i, -1, layout, () => true, ai) < 0, last: step(stops, i, 1, layout, () => true, ai) < 0, number: list.indexOf(s) + 1, count: list.length };
          await safe(hooks.draw, s, i, info);
          await safe(hooks.hush);
          await safe(hooks.speak, s.title + '. ' + textFor(s, layout));
          return true;
        }
        R.skipped.add(s);
        from = i;   // its target is not on screen: on to the next one, quietly
      }
    }
    // One move at a time: a press while a page opens waits for it.
    const queue = fn => { const p = (R.busy || Promise.resolve()).then(fn, fn); R.busy = p; return p; };
    R.start = () => queue(async () => { R.on = true; R.at = -1; R.skipped.clear(); if (!await land(1)) await R.endNow(); });
    R.next = () => queue(async () => { if (!R.on) return; if (!await land(1) && R.on) await R.endNow(); });
    R.back = () => queue(async () => { if (!R.on) return; await land(-1); });
    R.endNow = async () => { if (!R.on && R.at < 0) return; R.on = false; R.at = -1; await safe(hooks.hush); await safe(hooks.finish); };
    R.end = () => queue(R.endNow);
    R.key = key => { const a = keyAction(key); if (a === 'next') return R.next(); if (a === 'back') return R.back(); if (a === 'end') return R.end(); return null; };
    return R;
  }

  // Where the mark and the speech box go beside a target's box (rect: { left, top, width, height }), inside the view
  // ({ w, h }), with the mark's size and the box's size ({ w, h }). Right of the target first, then left, below,
  // above; on a target too big for any side (a whole page), inside its top right corner. Returns
  // { mark: { x, y }, box: { x, y }, side }.
  function place(rect, view, mark, box, gap) {
    const g = gap == null ? 14 : gap;
    const clampX = x => Math.max(8, Math.min(view.w - 8 - box.w, x));
    const clampY = y => Math.max(8, Math.min(view.h - 8 - box.h, y));
    const right = rect.left + rect.width, bottom = rect.top + rect.height;
    const need = mark.w + g + box.w;
    let side, mx, my;
    if (view.w - right - g >= need) { side = 'right'; mx = right + g; my = rect.top; }
    else if (rect.left - g >= need) { side = 'left'; mx = rect.left - g - mark.w; my = rect.top; }
    else if (view.h - bottom - g >= Math.max(mark.h, box.h)) { side = 'below'; mx = Math.max(8, Math.min(view.w - 8 - need, rect.left)); my = bottom + g; }
    else if (rect.top - g >= Math.max(mark.h, box.h)) { side = 'above'; mx = Math.max(8, Math.min(view.w - 8 - need, rect.left)); my = rect.top - g - Math.max(mark.h, box.h); }
    else { side = 'inside'; mx = Math.max(8, Math.min(view.w - 8 - need, right - g - need)); my = Math.max(8, rect.top + g); }
    mx = Math.max(8, Math.min(view.w - 8 - mark.w, mx));
    my = Math.max(8, Math.min(view.h - 8 - mark.h, my));
    const bx = side === 'left' ? clampX(mx - g - box.w) : clampX(mx + mark.w + g);
    return { mark: { x: Math.round(mx), y: Math.round(my) }, box: { x: Math.round(bx), y: Math.round(clampY(my)) }, side };
  }

  // ---- What of a part can be seen ----
  // (2026-12-18, the owner: "The AI guide will highlight fields in a window that extend below what is viewable in that
  // window. This needs to be fixed.") Boxes are { left, top, right, bottom } on the screen. clips: every box that cuts
  // what a part shows (the scrolling parts it sits in, its window's page, the screen), nearest first.
  function within(clips) {
    let c = null;
    for (const b of clips || []) c = c ? { left: Math.max(c.left, b.left), top: Math.max(c.top, b.top), right: Math.min(c.right, b.right), bottom: Math.min(c.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    return c;
  }
  // The seen part of a part's box: the box itself cut by the clips, what is hidden on each side (px; less than one
  // is not counted: a part's box ends at a fraction of a pixel, its window's page at a whole one), whether all of it
  // is seen, and whether none is.
  function seen(rect, clips) {
    const c = within(clips) || rect, px = v => (v >= 1 ? v : 0);
    const s = { left: Math.max(rect.left, c.left), top: Math.max(rect.top, c.top), right: Math.min(rect.right, c.right), bottom: Math.min(rect.bottom, c.bottom) };
    const cut = { top: px(c.top - rect.top), bottom: px(rect.bottom - c.bottom), left: px(c.left - rect.left), right: px(rect.right - c.right) };
    const none = s.right <= s.left || s.bottom <= s.top;
    return { rect: s, cut, whole: !none && !cut.top && !cut.bottom && !cut.left && !cut.right, none };
  }
  // Whether the part is scrolled into view first, and how: 'none' (all of it is seen), 'nearest' (the least scroll
  // that shows it all), or 'start' (it is bigger than where it is seen: its top left is brought in).
  function scrollFor(rect, clips) {
    if (seen(rect, clips).whole) return 'none';
    const c = within(clips);
    return c && (rect.bottom - rect.top > c.bottom - c.top || rect.right - rect.left > c.right - c.left) ? 'start' : 'nearest';
  }
  // The light around a part: its seen part with a little room (pad), never over what is outside where it is seen (a
  // window's edge, the screen), and the side the rest of it is hidden on ('below', 'above', 'left', 'right' or '';
  // the most hidden side), marked on the light. null when none of it is seen.
  function spot(rect, clips, pad) {
    const p = pad == null ? 6 : pad, s = seen(rect, clips);
    if (s.none) return null;
    const c = within(clips) || { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    const left = Math.max(c.left, s.rect.left - p), top = Math.max(c.top, s.rect.top - p);
    const right = Math.min(c.right, s.rect.right + p), bottom = Math.min(c.bottom, s.rect.bottom + p);
    const sides = [['below', s.cut.bottom], ['above', s.cut.top], ['right', s.cut.right], ['left', s.cut.left]].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    return { left: Math.round(left), top: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top), hidden: sides.length ? sides[0][0] : '' };
  }

  // The voice to speak with: only one the computer has itself (localService), never an online voice that sends the
  // words away. The script is English, so an English voice comes first on any computer (on one set to German the
  // German voice read it; bug hunt 3, BH3-021), the computer's own English (en-GB, en-US) first among those, a default
  // voice first among equals. null = none.
  function pickVoice(voices, lang) {
    const local = (voices || []).filter(v => v && v.localService === true);
    if (!local.length) return null;
    const want = String(lang || 'en-US').toLowerCase();
    const score = v => { const l = String(v.lang || '').toLowerCase().replace('_', '-'); return (l.slice(0, 2) === 'en' ? 8 : 0) + (l === want ? 4 : 0) + (l.slice(0, 2) === want.slice(0, 2) ? 2 : 0) + (v.default ? 0.5 : 0); };
    return local.slice().sort((a, b) => score(b) - score(a))[0];
  }

  // The kept choices, in the browser's storage (a store with getItem and setItem; one that throws keeps nothing).
  function read(store, key) { try { return store ? store.getItem(key) : null; } catch (e) { return null; } }
  function write(store, key, value) { try { if (store) store.setItem(key, value); return true; } catch (e) { return false; } }
  const isMuted = store => read(store, KEYS.muted) === '1';   // the voice is on unless muted
  const setMuted = (store, muted) => write(store, KEYS.muted, muted ? '1' : '0');
  const shownTimes = store => parseInt(read(store, KEYS.offerShown), 10) || 0;
  const offerAnswered = store => !!read(store, KEYS.offer) || shownTimes(store) >= OFFER_TIMES;
  const offerShown = store => write(store, KEYS.offerShown, String(shownTimes(store) + 1));
  const answerOffer = (store, answer) => write(store, KEYS.offer, answer === 'took' ? 'took' : 'declined');

  global.PantheonTour = { STOPS, KEYS, fits, textFor, step, keyAction, run, place, within, seen, scrollFor, spot, pickVoice, isMuted, setMuted, offerAnswered, offerShown, answerOffer };
})(typeof window !== 'undefined' ? window : globalThis);
