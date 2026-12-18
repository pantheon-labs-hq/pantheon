// The page side of the context cards (plan 56): which window is in front, and the "Ask about this" button.
// The cards themselves and their rules are in app/js/engine/page-context.js (PantheonPageContext); each page
// registers its own card in its own file. The button opens Cephalon Metis (app/js/cephalon.js) with the card's
// context and a starter question in the box; nothing is asked until the player presses Ask. Nothing is sent
// anywhere but the local AI on this PC. Uses main.js (el, current), cephalon.js (cephalonOn, cephalonPanel,
// cephalonChat, cephalonMount).
'use strict';

// The page of the window in front: on the desktop `current` follows the front window (desktop.js), in the Pages
// layout it is the page shown. null when no window is in front.
function pageContextFront() { return typeof current !== 'undefined' && current ? current : null; }
// The card of the window in front, cleaned, or null.
function pageContextNow() { return typeof PantheonPageContext !== 'undefined' ? PantheonPageContext.read(pageContextFront()) : null; }

// Called whenever the page row is drawn (renderNav in main.js), which follows every change of the page or window in
// front (show(), a window raised, the last window closed): when the front page is another one, the event
// "pantheon:front" ({ detail: { page } }) goes out once. The assistant's panel listens to it (cephalon.js).
function pageContextFrontChanged() {
  const page = pageContextFront();
  if (typeof PantheonPageContext === 'undefined' || !PantheonPageContext.frontChanged(page)) return;
  window.dispatchEvent(new CustomEvent('pantheon:front', { detail: { page } }));
}

// Opens the assistant about one card: the about card goes with the next question, the starter question is put in
// the box. With the local AI off it says so and opens nothing.
function pageContextAsk(about, button) {
  const P = typeof PantheonPageContext !== 'undefined' ? PantheonPageContext : null, a = P ? P.cleanAbout(about) : null;
  if (!a) return;
  if (typeof cephalonOn !== 'function' || !cephalonOn()) {
    if (button) { button.textContent = 'The assistant is off (Settings)'; button.disabled = true; button.title = 'Cephalon Metis, the local AI, is switched off. Switch it on in Settings to ask about this.'; }
    return;
  }
  cephalonChat.about = a;
  cephalonChat.q = P.starter(a);
  cephalonPanel.open = true;
  cephalonMount();
  const input = document.getElementById('cephalonInput');
  if (input) { input.focus(); input.select(); }
}
// The button, or null while the local AI is off (a card drawn then simply has none). about: { kind, name, facts }.
function askAboutButton(about, label) {
  if (typeof cephalonOn !== 'function' || !cephalonOn()) return null;
  const name = about && about.name ? String(about.name) : '';
  if (!name) return null;
  const b = el('button', { class: 'btn btn-quiet ask-about', type: 'button', 'data-ask-about': about.kind || 'item',
    title: 'Open Cephalon Metis (your local AI) with this card and a question to start from', 'aria-label': 'Ask Cephalon Metis about ' + name,
    onclick: ev => { ev.stopPropagation(); pageContextAsk(about, b); } }, label || '\u25c8 Ask about this');
  return b;
}
