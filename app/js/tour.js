// The tour guide (plan 59; the owner's idea of 2026-12-17: "Give the AI a tour guide mode that walks the user through
// the main parts of Pantheon, highlighting parts of the UI and explaining how it works. Make the AI icon move around
// the screen (animated) with a little speech box as he explains the different parts. Default to using an actual voice
// to speak, but have a mute button in the bottom corner where he usually sits.").
// The guide's own mark (drawn like the assistant's), a spotlight around each part, a speech box with Back, Next and
// End, the arrow keys and Esc, and a mute button in the assistant's corner. The words are scripted
// (engine/tour.js), so the tour works with the local AI off. The voice is the browser's own speech, with a voice the
// computer has itself (Windows' offline voices): nothing is sent anywhere. The mute and the first-run offer's answer
// are kept in the browser's storage. A part that is not on screen is skipped; the tour never stops a page working.
'use strict';

const tourUi = { run: null, nodes: null, stop: null, target: null, info: null, before: null, voice: undefined, voiceReady: null, noVoiceSaid: false, speech: undefined, onKey: null, onMove: null, frame: 0, sizes: null };

function tourStore() { try { return window.localStorage; } catch (e) { return null; } }
function tourLayout() { return typeof deskActive === 'function' && deskActive() ? 'desktop' : 'pages'; }
// No glide with motion turned down: Pantheon's setting, or the system's reduced motion while it is "auto".
function tourStill() { return motionStill(); }
// The assistant's side (it sits bottom right unless moved left), where the guide rests and the mute button sits.
function tourSide() { try { return localStorage.getItem('pantheon.cephalon.side') === 'left' ? 'left' : 'right'; } catch (e) { return 'right'; } }
function tourSpeech() { return tourUi.speech !== undefined ? tourUi.speech : (typeof speechSynthesis !== 'undefined' ? speechSynthesis : null); }

// ---- The parts on screen ----
// A target is drawn when it is on the page, not hidden, and has a size; on screen when some of it is inside the window.
function tourDrawn(node) {
  if (!node || !node.isConnected || node.closest('[hidden]') || !node.getClientRects().length) return false;
  const r = node.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}
// (2026-12-18, the owner: "The AI guide will highlight fields in a window that extend below what is viewable in that
// window.") What cuts what a part shows: each part it sits in that scrolls or clips (its window's page, a scrolling
// list inside it), inside their borders and scrollbars, nearest first, and the screen (2 px in, as the light was).
function tourBox(r) { return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }
function tourClips(node) {
  const out = [];
  for (let p = node.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const r = p.getBoundingClientRect(), left = r.left + p.clientLeft, top = r.top + p.clientTop;
    out.push({ left, top, right: left + (p.clientWidth || r.width), bottom: top + (p.clientHeight || r.height) });
  }
  out.push({ left: 2, top: 2, right: innerWidth - 2, bottom: innerHeight - 2 });
  return out;
}
function tourSeen(node) { return PantheonTour.seen(tourBox(node.getBoundingClientRect()), tourClips(node)); }
function tourVisible(node) { return tourDrawn(node) && !tourSeen(node).none; }
// The stop's part: the first of its targets that is drawn, scrolled into view first, in its window and any list it
// sits in (a button scrolled out of its window was skipped before; bug hunt 3, BH3-018; one below the bottom of its
// window was lit where it could not be seen), then only if some of it can be seen.
function tourFind(stop) {
  for (const sel of stop.targets || []) {
    let n = null; try { n = document.querySelector(sel); } catch (e) { /* a bad selector finds nothing */ }
    if (!tourDrawn(n)) continue;
    tourScrollTo(n);
    if (tourVisible(n)) return n;
  }
  return null;
}
function tourScrollTo(n) {
  const how = PantheonTour.scrollFor(tourBox(n.getBoundingClientRect()), tourClips(n));
  if (how === 'none' || typeof n.scrollIntoView !== 'function') return how;
  try { n.scrollIntoView({ block: how, inline: how, behavior: 'instant' }); } catch (e) { /* stays where it is */ }
  return how;
}
// The light follows its part when the part's window is sized or the part changes size (scrolls and the screen's
// resize are heard by tourStart).
function tourWatch(node) {
  if (tourUi.sizes) { tourUi.sizes.disconnect(); tourUi.sizes = null; }
  if (!node || typeof ResizeObserver !== 'function') return;
  tourUi.sizes = new ResizeObserver(() => { if (tourUi.onMove) tourUi.onMove(); });
  tourUi.sizes.observe(node);
  const win = node.closest('.desk-win'); if (win) tourUi.sizes.observe(win);
}
// The part lit now (kept while it is drawn, so a resize or scroll moves the light with it).
function tourTarget(stop) {
  if (tourUi.target && tourUi.target.stop === stop && tourDrawn(tourUi.target.node)) return tourUi.target.node;
  return null;
}
// A page drawn just now may take a moment: its target is looked for a little while.
function tourWaitFor(stop) {
  const tries = stop.page || stop.menu ? 12 : 1;
  return new Promise(done => {
    let n = 0;
    const look = () => { if (tourFind(stop)) return done(true); if (++n >= tries) return done(false); setTimeout(look, 100); };
    look();
  });
}

function tourMenuOpen() { const m = document.getElementById('sideMenu'); return !!m && !m.hidden; }
function tourMenu(open) { if (typeof toggleMenu === 'function' && tourMenuOpen() !== open) toggleMenu(open); }

// What the tour opens before a stop: its page, or the Start menu (and focus comes back to the speech box).
async function tourPrepare(stop) {
  if (stop.menu) { tourMenu(true); tourFocus(); return; }
  tourMenu(false);
  if (stop.page && typeof show === 'function') show(stop.page);
}

// ---- Drawing ----
function tourBuild() {
  if (tourUi.nodes) return tourUi.nodes;
  const side = tourSide();
  const shade = el('div', { class: 'tour-shade', id: 'tourShade', 'aria-hidden': 'true' });
  const mark = el('div', { class: 'tour-mark', id: 'tourMark', 'aria-hidden': 'true' }, '\u25c8');
  const title = el('strong', { class: 'tour-title', id: 'tourTitle' });
  const count = el('span', { class: 'tour-count dim' });
  const text = el('p', { class: 'tour-text', id: 'tourText' });
  const note = el('p', { class: 'tour-note dim', role: 'status' });
  const back = el('button', { class: 'btn btn-quiet', type: 'button', id: 'tourBack', 'aria-keyshortcuts': 'ArrowLeft', onclick: () => tourUi.run && tourUi.run.back() }, 'Back');
  const next = el('button', { class: 'btn btn-main', type: 'button', id: 'tourNext', 'aria-keyshortcuts': 'ArrowRight', onclick: () => tourUi.run && tourUi.run.next() }, 'Next');
  const end = el('button', { class: 'btn btn-quiet', type: 'button', id: 'tourEnd', 'aria-keyshortcuts': 'Escape', onclick: () => tourUi.run && tourUi.run.end() }, 'End');
  const box = el('section', { class: 'tour-box', id: 'tourBox', role: 'dialog', 'aria-labelledby': 'tourTitle', 'aria-describedby': 'tourText' },
    el('div', { class: 'tour-head' }, title, count), text, note, el('div', { class: 'tour-buttons' }, back, next, end));
  const mute = el('button', { class: 'tour-mute tour-' + side, id: 'tourMute', type: 'button', onclick: () => tourToggleMute() });
  const root = el('div', { class: 'tour-root' + (tourStill() ? ' tour-still' : ''), id: 'tourRoot' }, shade, mark, box, mute);
  document.body.append(root);
  tourUi.nodes = { root, shade, mark, box, title, count, text, note, back, next, end, mute };
  tourMuteDraw();
  // The mark starts at rest, then glides (the next frame) to its first place.
  const rest = tourRest();
  mark.style.transform = 'translate(' + rest.x + 'px, ' + rest.y + 'px)';
  return tourUi.nodes;
}

// Where the guide rests: in the assistant's corner, just above the mute button.
function tourRest() {
  const size = 44, side = tourSide();
  return { x: side === 'left' ? 16 : innerWidth - 16 - size, y: innerHeight - 48 - size - 12 - size };
}

function tourMuteDraw() {
  const n = tourUi.nodes; if (!n) return;
  const muted = PantheonTour.isMuted(tourStore());
  n.mute.replaceChildren(muted ? '\u{1F507}' : '\u{1F50A}');
  n.mute.setAttribute('aria-pressed', String(muted));
  n.mute.setAttribute('aria-label', muted ? 'Turn the guide\'s voice on' : 'Mute the guide\'s voice');
}

function tourDraw(stop, index, info) {
  const n = tourBuild();
  tourUi.stop = stop; tourUi.info = info;
  if (!stop.menu) tourMenu(false);
  n.title.textContent = stop.title;
  n.count.textContent = info ? ' ' + info.number + ' of ' + info.count : '';
  n.text.textContent = PantheonTour.textFor(stop, tourLayout());
  n.back.hidden = !!(info && info.first);
  n.next.textContent = info && info.last ? 'Finish' : 'Next';
  const node = tourFind(stop);
  tourUi.target = node ? { stop, node } : null;
  tourWatch(node);
  tourPlace();
  tourFocus();
}

// Places the spotlight, the mark and the box for the stop shown (again on a resize or scroll).
function tourPlace() {
  const n = tourUi.nodes, stop = tourUi.stop; if (!n || !stop) return;
  const target = tourTarget(stop);
  const view = { w: innerWidth, h: innerHeight }, markSize = { w: 44, h: 44 };
  const box = { w: Math.min(n.box.offsetWidth || 340, 360), h: Math.min(n.box.offsetHeight || 160, 320) };
  // The light covers only what of the part can be seen in its window; a side where more of it is hidden is marked.
  let spot = target ? PantheonTour.spot(tourBox(target.getBoundingClientRect()), tourClips(target), 6) : null;
  const lit = !!spot;
  if (lit) {
    n.shade.classList.remove('tour-shade-all');
    n.shade.dataset.hidden = spot.hidden;
  } else {
    delete n.shade.dataset.hidden;
    // Nothing to light: the guide stays in his corner and the screen is dimmed a little.
    const rest = tourRest();
    spot = { left: rest.x, top: rest.y, width: markSize.w, height: markSize.h };
    n.shade.classList.add('tour-shade-all');
  }
  Object.assign(n.shade.style, { left: spot.left + 'px', top: spot.top + 'px', width: spot.width + 'px', height: spot.height + 'px' });
  let p;
  if (lit) p = PantheonTour.place(spot, view, markSize, box);
  else {
    const rest = tourRest();
    p = { mark: rest, box: { x: tourSide() === 'left' ? rest.x : Math.max(8, rest.x + markSize.w - box.w), y: Math.max(8, rest.y - 12 - box.h) }, side: 'rest' };
  }
  n.mark.style.transform = 'translate(' + p.mark.x + 'px, ' + p.mark.y + 'px)';
  Object.assign(n.box.style, { left: p.box.x + 'px', top: p.box.y + 'px' });
  n.box.dataset.side = p.side;
}

function tourFocus() { const n = tourUi.nodes; if (n && !n.box.contains(document.activeElement)) n.next.focus({ preventScroll: true }); }

// ---- The voice ----
// The computer's own voices may come a moment after the page asks for them.
function tourVoices() {
  const s = tourSpeech();
  if (!s || typeof s.getVoices !== 'function') return Promise.resolve([]);
  const now = s.getVoices() || [];
  if (now.length) return Promise.resolve(now);
  return new Promise(done => {
    let over = false;
    const finish = () => { if (over) return; over = true; done(s.getVoices() || []); };
    try { s.addEventListener('voiceschanged', finish, { once: true }); } catch (e) { /* older browsers: the timer decides */ }
    setTimeout(finish, 1500);
  });
}
// The voice is looked up beside the tour, not before it: the box, its buttons and the keys work at once, and the
// first words are said when the voices come (the box was empty and dead for up to 1.5 s; bug hunt 3, BH3-022).
function tourVoiceLookup() {
  const lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  tourUi.voice = undefined;
  const s = tourSpeech();
  const now = s && typeof s.getVoices === 'function' ? (s.getVoices() || []) : [];
  if (now.length || !s) { tourUi.voice = PantheonTour.pickVoice(now, lang); tourUi.voiceReady = Promise.resolve(); return; }
  tourUi.voiceReady = tourVoices().then(list => { tourUi.voice = PantheonTour.pickVoice(list, lang); });
}
function tourSay(text) {
  const s = tourSpeech();
  if (PantheonTour.isMuted(tourStore())) return;
  if (tourUi.voice === undefined && tourUi.voiceReady) {
    // Not known yet: said when the voices come, if the same stop is still shown.
    const stop = tourUi.stop;
    tourUi.voiceReady.then(() => { if (tourUi.voice !== undefined && tourUi.stop === stop && tourUi.run && tourUi.run.on) tourSay(text); });
    return;
  }
  if (!s || !tourUi.voice || typeof SpeechSynthesisUtterance === 'undefined') { tourNoVoice(); return; }
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = tourUi.voice; u.lang = tourUi.voice.lang; u.rate = 1; u.pitch = 1;
    s.speak(u);
  } catch (e) { tourNoVoice(); }
}
function tourHush() { const s = tourSpeech(); try { if (s && typeof s.cancel === 'function') s.cancel(); } catch (e) { /* nothing to stop */ } }
// Said once a tour: no voice of the computer's own was found, so the words are shown only.
function tourNoVoice() {
  if (tourUi.noVoiceSaid || !tourUi.nodes) return;
  tourUi.noVoiceSaid = true;
  tourUi.nodes.note.textContent = 'No voice was found on this computer, so I will show the words only.';
}
function tourToggleMute() {
  const muted = !PantheonTour.isMuted(tourStore());
  PantheonTour.setMuted(tourStore(), muted);
  tourMuteDraw();
  if (muted) tourHush();
  else if (tourUi.stop) tourSay(tourUi.stop.title + '. ' + PantheonTour.textFor(tourUi.stop, tourLayout()));
}

// ---- Starting and ending ----
// The tour's keys (Right, Left, Esc) are its own only in its box, on its mute button, or with nothing in particular
// in focus (the page body). On a page control, the control keeps them: a widget's handle moves with the arrows, a
// sub-tab bar steps with them, and an open panel closes with Esc (bug hunt 3, BH3-003 and BH3-055). A held arrow
// moves one stop, not every stop (BH3-053).
function tourOwnsKey(target) {
  const n = tourUi.nodes;
  if (!target || target === document || target === document.body || target === document.documentElement) return true;
  return !!(n && target.nodeType === 1 && n.root.contains(target));
}
// opts (for the tests): stops, the speech to use.
async function tourStart(opts) {
  const o = opts || {};
  // One tour at a time, from the moment it starts (two quick starts left two key listeners; bug hunt 3, BH3-014).
  if (document.documentElement.dataset.tour === 'on') return tourUi.run;
  document.documentElement.dataset.tour = 'on';
  tourOfferClose();
  if (o.speech !== undefined) tourUi.speech = o.speech;
  tourUi.noVoiceSaid = false;
  // What to put back afterwards: the page in front, the windows open (and which were minimised), their order, the
  // focus, and Home's Arrange mode (bug hunt 3, BH3-015 and BH3-019).
  const deskOn = typeof desk !== 'undefined' && desk && desk.on && desk.d;
  const windows = {};
  if (deskOn) for (const id of Object.keys(desk.wins)) windows[id] = !!(desk.d.windows[id] && desk.d.windows[id].min);
  tourUi.before = {
    page: typeof current !== 'undefined' ? current : null,
    windows: deskOn ? windows : null,
    stack: deskOn ? desk.d.stack.slice() : null,
    front: deskOn && typeof deskFront === 'function' ? deskFront() : null,
    arrange: typeof todayArrange !== 'undefined' && todayArrange ? !!todayArrange.on : null,
    focus: document.activeElement
  };
  tourBuild();
  tourUi.onKey = e => {
    if (!tourUi.run || !tourUi.run.on) return;
    const a = PantheonTour.keyAction(e.key);
    if (!a || !tourOwnsKey(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;
    tourUi.run.key(e.key);
  };
  document.addEventListener('keydown', tourUi.onKey, true);
  tourUi.onMove = () => { cancelAnimationFrame(tourUi.frame); tourUi.frame = requestAnimationFrame(tourPlace); };
  window.addEventListener('resize', tourUi.onMove);
  window.addEventListener('scroll', tourUi.onMove, true);
  tourVoiceLookup();
  tourUi.run = PantheonTour.run(o.stops || PantheonTour.STOPS, {
    layout: tourLayout, ai: () => typeof cephalonOn === 'function' && cephalonOn(), prepare: tourPrepare, here: tourWaitFor, draw: tourDraw, speak: tourSay, hush: tourHush, finish: tourFinish
  });
  await tourUi.run.start();
  return tourUi.run;
}

// A place the keyboard can be put back on: on the page, shown, and able to take it.
function tourCanFocus(node) {
  return !!(node && node !== document.body && node.isConnected && typeof node.focus === 'function' && !node.closest('[hidden]') && node.getClientRects().length);
}

function tourFinish() {
  document.removeEventListener('keydown', tourUi.onKey, true);
  window.removeEventListener('resize', tourUi.onMove);
  window.removeEventListener('scroll', tourUi.onMove, true);
  cancelAnimationFrame(tourUi.frame);
  tourWatch(null);
  if (tourUi.nodes) tourUi.nodes.root.remove();
  tourUi.nodes = null; tourUi.stop = null; tourUi.target = null; tourUi.info = null;
  delete document.documentElement.dataset.tour;
  tourMenu(false);
  // Things are put back as they were: the windows the tour opened close, those it brought up are minimised again,
  // the order of the windows comes back, and so does the page that was in front, and Home's Arrange mode.
  const b = tourUi.before || {}; tourUi.before = null;
  let arranged = false;
  if (b.arrange !== null && b.arrange !== undefined && typeof todayArrange !== 'undefined' && todayArrange && !!todayArrange.on !== b.arrange) { todayArrange.on = b.arrange; arranged = true; }
  try {
    if (b.windows && typeof desk !== 'undefined' && desk && desk.on && desk.d) {
      for (const id of Object.keys(desk.wins)) if (!(id in b.windows) && typeof deskClose === 'function') deskClose(id);
      if (arranged && desk.wins.home && typeof show === 'function') show('home');
      if (typeof deskRaise === 'function') for (const id of b.stack || []) if (desk.wins[id] && !b.windows[id]) deskRaise(id, true);
      if (typeof deskMinimise === 'function') for (const id of Object.keys(b.windows)) if (b.windows[id] && desk.wins[id] && desk.d.windows[id] && !desk.d.windows[id].min) deskMinimise(id);
      if (b.front && desk.wins[b.front] && typeof deskRaise === 'function') deskRaise(b.front);
    } else if (!b.windows && typeof show === 'function') {
      if (b.page && typeof current !== 'undefined' && current !== b.page) show(b.page);
      else if (arranged && typeof current !== 'undefined' && current === 'home') show('home');
    }
  } catch (e) { /* the page stays where the tour left it */ }
  // The keyboard goes back where it was; when that is gone or hidden (the Start menu's entry), to the Start button,
  // or the page (it was left on the page body; bug hunt 3, BH3-054).
  let to = tourCanFocus(b.focus) ? b.focus : null;
  if (!to) { const button = document.getElementById('menuButton'); to = tourCanFocus(button) ? button : document.getElementById('main'); }
  if (to && typeof to.focus === 'function') {
    if (to.id === 'main' && !to.hasAttribute('tabindex')) to.setAttribute('tabindex', '-1');
    to.focus({ preventScroll: true });
  }
}

// ---- The Start menu's entry and the first-run offer ----
// While "Go to" has words in it the list shows only what they find, and the entry steps aside. Called on each key
// typed, and by the menu when it opens and empties the box (main.js toggleMenu; that fires no typing event, so the
// entry stayed hidden; bug hunt 3, BH3-016).
function tourEntrySync() {
  const entry = document.getElementById('tourEntry'), box = document.getElementById('goTo');
  if (entry) entry.hidden = !!(box && box.value.trim());
}
function tourEntryMount() {
  const nav = document.getElementById('sideNav');
  if (!nav || document.getElementById('tourEntry')) return;
  const entry = el('div', { class: 'tour-entry', id: 'tourEntry' },
    el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { tourMenu(false); tourStart(); } }, '\u25c8 Take the tour'),
    el('span', { class: 'dim' }, ' A short guided walk through Pantheon\'s main parts, spoken aloud.'));
  nav.after(entry);
  const box = document.getElementById('goTo');
  if (box) box.addEventListener('input', tourEntrySync);
  tourEntrySync();
}

function tourOfferClose() { const o = document.getElementById('tourOffer'); if (o) o.remove(); }
// The offer's own mute button: the tour speaks from its first words, so the voice can be turned off before it starts
// (the offer named "the button in the corner", which is not there until the tour runs; bug hunt 3, BH3-052).
function tourOfferMuteDraw(button) {
  const muted = PantheonTour.isMuted(tourStore());
  button.replaceChildren(muted ? '\u{1F507} Voice off' : '\u{1F50A} Voice on');
  button.setAttribute('aria-pressed', String(muted));
}
// The offer sits beside the assistant's mark, and steps aside while the assistant's panel is open (tour.css). Left
// unanswered it comes back on the next starts, three times in all (bug hunt 3, BH3-017).
function tourOffer() {
  if (PantheonTour.offerAnswered(tourStore()) || document.getElementById('tourOffer') || document.documentElement.dataset.tour === 'on') return;
  PantheonTour.offerShown(tourStore());
  const side = tourSide();
  const answer = took => { PantheonTour.answerOffer(tourStore(), took ? 'took' : 'declined'); tourOfferClose(); if (took) tourStart(); };
  const mute = el('button', { class: 'btn btn-quiet', type: 'button', id: 'tourOfferMute', onclick: () => { PantheonTour.setMuted(tourStore(), !PantheonTour.isMuted(tourStore())); tourOfferMuteDraw(mute); } });
  tourOfferMuteDraw(mute);
  const offer = el('div', { class: 'tour-offer tour-' + side, id: 'tourOffer' },
    el('section', { class: 'tour-box tour-offer-box', role: 'dialog', 'aria-labelledby': 'tourOfferTitle' },
      el('div', { class: 'tour-head' }, el('strong', { id: 'tourOfferTitle' }, 'New to Pantheon?')),
      el('p', { class: 'tour-text' }, 'I can show you around its main parts in about two minutes. I speak aloud: turn my voice off here, or with the speaker button during the tour.'),
      el('div', { class: 'tour-buttons' },
        mute,
        el('button', { class: 'btn btn-main', type: 'button', id: 'tourOfferTake', onclick: () => answer(true) }, 'Take the tour'),
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-description': 'It is not offered again. The tour stays at the bottom of Go to, or of the Start menu on the desktop.', onclick: () => answer(false) }, 'No thanks'))),
    el('div', { class: 'tour-mark tour-mark-rest', 'aria-hidden': 'true' }, '\u25c8'));
  // (a11y pass) Escape puts it away for now (it is offered again next time, as it is unanswered).
  offer.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); tourOfferClose(); } });
  document.body.append(offer);
  // (a11y pass) The keyboard is taken to it while nothing else has it: it was reached only by a Tab through the whole
  // app, at the end of the page. Not while the player is using something.
  const at = document.activeElement;
  if (!at || at === document.body || at === document.documentElement) { const take = document.getElementById('tourOfferTake'); if (take) take.focus({ preventScroll: true }); }
}

// Once the page is up and its settings are read: the entry in the Start menu, and the offer if never answered.
function tourBoot() {
  if (!document.getElementById('sideMenu')) return;   // not Pantheon's page (the engine test page loads this file too)
  let waited = 0;
  const tick = () => {
    const ready = typeof settingsLoaded !== 'undefined' && settingsLoaded;
    if (!ready && waited < 60000) { waited += 500; setTimeout(tick, 500); return; }
    tourEntryMount();
    setTimeout(tourOffer, 2500);
  };
  tick();
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tourBoot);
  else tourBoot();
}
