// The page side of the context cards (plan 56): which window is in front, and the "Ask about this" button.
// The cards themselves and their rules are in app/js/engine/page-context.js (PantheonPageContext); each page
// registers its own card in its own file. The button opens Cephalon Metis (app/js/cephalon.js) with the card's
// context and a starter question in the box; nothing is asked until the player presses Ask. Nothing is sent
// anywhere but the local AI on this PC, when one is set up. Uses main.js (el, current), cephalon.js (cephalonOn, cephalonPanel,
// cephalonChat, cephalonMount).
'use strict';

// The page of the window in front: on the desktop `current` follows the front window (desktop.js), in the Pages
// layout it is the page shown. null when no window is in front.
function pageContextFront() { return typeof current !== 'undefined' && current ? current : null; }
// The label a page's sub-tab shows (its button drawn by subTabs in blocks.js), without its small count; '' when the
// tab is not drawn. (BH3-040: a card names the tab as the player sees it.)
function pageContextTabLabel(page, id) {
  if (typeof document === 'undefined') return '';
  const b = document.getElementById('subtab-' + page + '-' + id);
  if (!b) return '';
  const n = b.querySelector('.subtab-count');
  let s = b.textContent || '';
  if (n && n.textContent) s = s.slice(0, s.length - n.textContent.length);
  return s.trim();
}
// The card of the window in front, cleaned, or null.
function pageContextNow() { return typeof PantheonPageContext !== 'undefined' ? PantheonPageContext.read(pageContextFront(), { tabName: pageContextTabLabel }) : null; }

// Called whenever the page row is drawn (renderNav in main.js), which follows every change of the page or window in
// front (show(), a window raised, the last window closed): when the front page is another one, the event
// "pantheon:front" ({ detail: { page } }) goes out once. The assistant's panel listens to it (cephalon.js).
function pageContextFrontChanged() {
  const page = pageContextFront();
  if (typeof PantheonPageContext === 'undefined' || !PantheonPageContext.frontChanged(page)) return;
  window.dispatchEvent(new CustomEvent('pantheon:front', { detail: { page } }));
}

// (BH3-036) Called each time the assistant's panel is drawn (cephalonMount, which follows every change of the settings):
// when Metis was switched on or off since, the open windows are drawn again, so their "Ask about this" buttons
// come or go (the minimised ones when they come forward), and switched off, the card asked about is forgotten.
function pageContextAiChanged() {
  const on = typeof cephalonOn === 'function' && cephalonOn();
  if (typeof PantheonPageContext === 'undefined' || !PantheonPageContext.aiChanged(on)) return;
  if (!on && typeof cephalonChat !== 'undefined') cephalonChat.about = null;
  if (typeof desk !== 'undefined' && desk.on && typeof deskDataChanged === 'function') {
    for (const id of Object.keys(desk.wins || {})) if (desk.wins[id]) desk.wins[id].drawn = null;   // drawn before the switch
    deskDataChanged(false);
  }
}

// Opens the assistant about one card: the about card goes with the next question, the starter question is put in
// the box. With Metis off it says so and opens nothing.
function pageContextAsk(about, button) {
  const P = typeof PantheonPageContext !== 'undefined' ? PantheonPageContext : null, a = P ? P.cleanAbout(about) : null;
  if (!a) return;
  if (typeof cephalonOn !== 'function' || !cephalonOn()) {
    if (button) { button.textContent = 'The assistant is off (Settings)'; button.disabled = true; button.setAttribute('aria-description', 'Cephalon Metis is switched off. Switch it on in Settings to ask about this.'); }
    return;
  }
  // (BH3-044) A pop-up card the button sits on (Ebisu's ware callout) is closed first, so it does not stay over the panel.
  if (button && button.closest && button.closest('.ware-callout') && typeof ebisuCalloutClose === 'function') ebisuCalloutClose();
  cephalonChat.about = a;
  // (BH3-043) The starter question goes only into an empty box: a half-typed question stays.
  if (!String(cephalonChat.q || '').trim()) cephalonChat.q = typeof cephalonAiOn === 'function' && !cephalonAiOn() && typeof PantheonMetisBasic !== 'undefined' ? PantheonMetisBasic.starter(a) : P.starter(a);
  cephalonPanel.open = true;
  cephalonMount();
  const input = document.getElementById('cephalonInput');
  if (input) { input.focus(); input.select(); }
}
// The button, or null while Metis is off (a card drawn then simply has none). about: { kind, name, facts }.
function askAboutButton(about, label) {
  if (typeof cephalonOn !== 'function' || !cephalonOn()) return null;
  // (BH3-042) Only a card that can be asked about (its name not empty or private, as cleanAbout says) gets a button.
  const a = typeof PantheonPageContext !== 'undefined' ? PantheonPageContext.cleanAbout(about) : null, name = a ? a.name : '';
  if (!name) return null;
  const b = el('button', { class: 'btn btn-quiet ask-about', type: 'button', 'data-ask-about': about.kind || 'item',
    'aria-label': 'Ask Cephalon Metis about ' + name,
    onclick: ev => { ev.stopPropagation(); pageContextAsk(about, b); } }, label || '\u25c8 Ask about this');
  return b;
}

// (BH3-046) Settings' card: the tab open and the switches set (no paths, no account: only on, off and names).
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('settings', () => {
  const u = typeof userSettings !== 'undefined' && userSettings ? userSettings : {}, onOff = v => (v ? 'on' : 'off');
  const theme = typeof THEMES !== 'undefined' && Array.isArray(THEMES) ? THEMES.find(t => t.id === u.theme) : null;
  return { title: 'Settings', tab: typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('settings') : '',
    filters: [{ what: 'Theme', value: theme ? theme.name : '' }, { what: 'Layout', value: u.layout === 'desktop' ? 'windows' : 'pages' },
      { what: 'Cephalon Metis', value: u.metisBasic !== 'off' ? 'answers basic questions without AI' : 'built-in answers off' }, { what: 'Local AI', value: u.cephalon === 'on' ? 'on' + (u.cephalonModel ? ' (' + u.cephalonModel + ')' : ', no model picked') : 'off' },
      { what: 'WARFRAME Wiki reading', value: onOff(u.wikiData !== 'off') }, { what: 'Trade prices', value: onOff(u.marketPrices !== 'off') },
      { what: 'Warframe updates', value: onOff(u.gameUpdater === 'on') }, { what: 'Pantheon updates by themselves', value: onOff(u.appAutoUpdate !== 'off') }] };
});
