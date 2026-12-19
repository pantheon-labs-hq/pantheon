// Tests for the accessibility pass (2026-12-19): keyboard-only use, names and roles, reduced motion, colour-only signs.
// Every account and page here is made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('a11y: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };
  // One top-level function of a page script, by its name, as source text.
  const fnSrc = (src, name) => { const at = src.indexOf('function ' + name + '('); return at < 0 ? '' : src.slice(at, src.indexOf('\n}\n', at) + 2); };
  const flush = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  // A redraw of a page (a tab or toggle pressed, Kairos's minute, Home's refresh) put focus on the page's start unless
  // it was in a text box: the next Tab began again from the top.
  T('a page drawn again gives the keyboard\'s focus back to the same control, or to the one in its place', async () => {
    const src = read('/js/main.js');
    const sel = (src.match(/const FOCUSABLE_SEL = ('[^\n]*');/) || [])[1];
    const swapMain = new Function('pageNodes', 'FOCUSABLE_SEL', fnSrc(src, 'swapMain') + '\nreturn swapMain;')(n => (Array.isArray(n) ? n : [n]), eval(sel));
    const main = el('div', {}); document.body.append(main);
    const page = (names, extra) => [el('h2', {}, 'Made-up page'), ...names.map(n => el('button', { type: 'button' }, n)), extra || null].filter(Boolean);
    const problems = [];
    try {
      swapMain(main, page(['One', 'Two', 'Three']), 'madeup');
      main.querySelectorAll('button')[1].focus();
      swapMain(main, page(['One', 'Two', 'Three']), 'madeup');
      if (document.activeElement.textContent !== 'Two' || !main.contains(document.activeElement)) problems.push('the same button: ' + document.activeElement.tagName);
      // its name changed (a toggle that says its state): the control in its place
      swapMain(main, page(['One', 'Two (on)', 'Three']), 'madeup');
      if (document.activeElement.textContent !== 'Two (on)') problems.push('the one in its place: ' + document.activeElement.textContent);
      // (bug hunt 7) its row moved away: the control now in its place was there before (another row's), so not that one
      swapMain(main, page(['Not from it (Alpha)', 'Not from it (Beta)', 'Not from it (Gamma)']), 'madeup');
      main.querySelectorAll('button')[0].focus();
      swapMain(main, page(['Not from it (Beta)', 'Not from it (Gamma)', 'Undo (Alpha)']), 'madeup');
      if (main.contains(document.activeElement) && /Beta/.test(document.activeElement.textContent)) problems.push('another row\'s control took focus: ' + document.activeElement.textContent);
      // (bug hunt 7) a redraw the player did not cause (no key or click for 5 s): the same control, never the one in its place
      window.swapUserAt = performance.now() - 60000;
      try {
        swapMain(main, page(['One', 'Two', 'Three']), 'madeup'); main.querySelectorAll('button')[1].focus();
        swapMain(main, page(['One', 'Two', 'Three']), 'madeup');
        if (document.activeElement.textContent !== 'Two') problems.push('a timer redraw lost the same control: ' + document.activeElement.textContent);
        swapMain(main, page(['One', 'Two (on)', 'Three']), 'madeup');
        if (main.contains(document.activeElement)) problems.push('a timer redraw moved focus to the control in its place: ' + document.activeElement.textContent);
      } finally { delete window.swapUserAt; }
      if (!/var swapUserAt = -Infinity;/.test(src) || !/for \(const t of \['keydown', 'pointerdown'\]\) document\.addEventListener\(t, \(\) => \{ swapUserAt = performance\.now\(\); \}, true\);/.test(src)) problems.push('the player\'s last key or click is not noted');
      // a summary
      const det = () => el('details', {}, el('summary', {}, 'More'), el('p', {}, 'made up'));
      swapMain(main, page(['One'], det()), 'madeup'); main.querySelector('summary').focus();
      swapMain(main, page(['One'], det()), 'madeup');
      if (document.activeElement.tagName !== 'SUMMARY') problems.push('the summary: ' + document.activeElement.tagName);
      // another page: started fresh, focus is not moved into it
      swapMain(main, page(['A']), 'other');
    } finally { main.remove(); }
    if (!/'data-nav': m\.id/.test(src) || !/if \(navFocus\) \{ const back = /.test(src)) problems.push('the page buttons are not given focus back when drawn again');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // Hephaestus: a slot's overlay closed (Done, Escape, a click beside it) left focus on the page's start, as the page
  // draws its grid again: each mod picked by keyboard began again from the top. The slot gets it back.
  T('a slot\'s overlay, closed, gives the keyboard back to its slot in the grid drawn anew', () => {
    const grid = () => el('div', { class: 'made-up-grid' }, el('div', { 'data-slot': 'mod0' }, el('button', { type: 'button' }, 'slot 1')), el('div', { 'data-slot': 'mod1' }, el('button', { type: 'button' }, 'slot 2')));
    let g = grid(); document.body.append(g);
    try {
      g.querySelector('[data-slot="mod1"] button').focus();
      slotOverlay.show([el('select', { 'aria-label': 'Made-up pick' }, el('option', {}, 'a'))], () => { const n = grid(); g.replaceWith(n); g = n; });
      if (!slotOverlay.isOpen()) throw new Error('not open');
      slotOverlay.done();
      const at = document.activeElement;
      return at && at.textContent === 'slot 2' && g.contains(at);
    } finally { if (slotOverlay.isOpen()) slotOverlay.close(); g.remove(); }
  });

  // The desktop's icons and Lachesis's adversary tiles were buttons given role="listitem": a screen reader said "list
  // item", not "button" (nor the tile's pressed state), and an icon opened only on a key's own Enter, not on Space or a
  // screen reader's press. The adversary grid also lost the keyboard at every tile pressed.
  T('the desktop\'s icons and the adversary tiles are buttons that open by keyboard and keep the keyboard', () => {
    const desk = read('/js/desktop.js'), adv = read('/js/lachesis-adversaries.js'), problems = [];
    if (/role: 'listitem'/.test(desk) || /role: 'listitem'/.test(adv)) problems.push('a button is still a list item');
    if (!/onclick: e => \{ if \(e\.detail === 0\) show\(id\); \}/.test(desk)) problems.push('an icon does not open on a keyboard press');
    if (/onkeydown: e => \{ if \(e\.key === 'Enter'\) show\(id\); \}/.test(desk)) problems.push('an icon still opens twice on Enter');
    if (!/id: 'deskIcons', role: 'group'/.test(desk) || !/class: 'adv-grid', role: 'group'/.test(adv)) problems.push('a list holds no list items');
    if (!/if \(had != null\) \{ const back = grid\.querySelector\('\[data-adv="' \+ had \+ '"\]'\); if \(back\) back\.focus/.test(adv)) problems.push('a tile pressed loses the keyboard');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // A desktop window's title bar took Enter as "maximise" from its own Minimise, Maximise and Close buttons too: Enter
  // on Maximise did nothing, on Close it maximised the window first (and it reopened maximised).
  T('a desktop window\'s title bar keys are its own, not its buttons\'', () => {
    const src = read('/js/desktop.js'), at = src.indexOf("title.addEventListener('keydown', e => {");
    const body = at < 0 ? '' : src.slice(at, src.indexOf('\n  });', at));
    return /\n\s*if \(e\.target !== title\) return;\n\s*const k = /.test(body) && body.indexOf('e.target !== title') < body.indexOf("deskMaxToggle(id)");
  });

  // The ability calculator (an item's abilities) and "From your build" had selects and number boxes with no name: a
  // screen reader said "combo box 3", then "spin button 100" four times.
  T('the ability calculator\'s and the build line\'s selects and boxes are named', () => {
    const src = read('/js/main.js'), problems = [];
    const want = ["'aria-label': 'Ability rank'", "'aria-label': a.name + ': ' + c.label", "STAT_LABEL[k]) + ' (%)'", "'Reactor house'", "'Reactor mark'", "'Where the reactor\\'s rolls sit'", "'Offense invigoration'", "'Utility invigoration'", "el('select', { 'aria-label': 'Build' })"];
    for (const w of want) if (src.indexOf(w) < 0) problems.push('missing ' + w);
    if (/el\('select', \{\}\)/.test(src)) problems.push('a select with no name is left');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // The same in the build scorer's settings, Mímir's "Add an expected change" and Huginn's Advanced settings.
  T('the scoring settings, the expected-change form and Huginn\'s settings boxes are named', () => {
    const problems = [];
    const pl = read('/js/planner-ui.js'), ex = read('/js/expected-changes.js'), hu = read('/js/huginn.js');
    for (const w of ["'Crowd control weight: ' + t", "'Survival weight: ' + t", "'Halvings from the best to a score of 0'", "'Status types on the target'", "type: 'checkbox', 'aria-label': 'Galvanized and arcane stacks full'"]) if (pl.indexOf(w) < 0) problems.push('scoring: ' + w);
    if (ex.indexOf("kind: el('select', { 'aria-label': 'Kind of change' }") < 0) problems.push('expected change: the kind');
    if ((ex.match(/'aria-label': /g) || []).length < 6) problems.push('expected change: a box with no name');
    if (hu.indexOf("'aria-label': name + ' (' + unit + ')'") < 0 || hu.indexOf("'hours', 'Check every')") < 0) problems.push('huginn');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // Whether a mod's polarity fits its slot was green or red alone (the Forma table's drain numbers, a mod card's drain):
  // a red-green colour-blind player could not tell a good Forma from a bad one, and a screen reader heard nothing.
  T('a polarity match or mismatch is said by a mark and in words, not by colour alone', () => {
    const he = read('/js/hephaestus.js'), problems = [];
    if (he.indexOf("const fitMark = d && d.fit === 'match' ? ' \\u25BC' : d && d.fit === 'mismatch' ? ' \\u25B2' : '';") < 0) problems.push('the Forma table has no mark');
    if (he.indexOf("' of ' + b.name + fitWords + (picked ?") < 0) problems.push('the Forma cell does not say the fit');
    const C = typeof PantheonCapacity !== 'undefined' ? PantheonCapacity : null;
    const mod = { name: 'Made-up Mod', baseDrain: 4, fusionLimit: 5, polarity: 'madurai', type: 'Primary' };
    const card = slot => modCard(mod, 5, { slotPolarity: slot, width: 200 }).getAttribute('aria-label') || '';
    if (C && !/polarity matches the slot/.test(card('madurai'))) problems.push('a matching card says nothing: ' + card('madurai'));
    if (C && !/does not match/.test(card('naramon'))) problems.push('a mismatched card says nothing: ' + card('naramon'));
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // Reduced motion: some motion stopped only for Windows's setting (Pantheon's own "Reduced" let it run), some only for
  // Pantheon's, two rules asked for a value the setting never has ("off"), the 1999 calendar's art changed every second
  // whatever was set, a mod card's long text crawled and two jumps glided with no check at all.
  T('motion turned down (Pantheon\'s "Reduced", or Windows\'s under "Follow Windows") stops every moving thing', () => {
    const problems = [];
    const css = { pantheon: read('/css/pantheon.css'), parts: read('/css/parts.css'), archimedea: read('/css/archimedea.css') };
    if (/data-motion="off"/.test(css.pantheon)) problems.push('pantheon.css still asks for "off"');
    // every animated thing: a rule for Pantheon's "Reduced" and one for Windows's setting under "Follow Windows"
    const both = [['pantheon', '.shard-tau::before'], ['pantheon', '.goto-flash'], ['pantheon', '.bg-pop'], ['pantheon', '.ware-flash'], ['pantheon', '.gm-rc-ice'], ['pantheon', '.desk-toast'],
      ['pantheon', '.cal-deco-summer'], ['pantheon', '.cal-next-deco'], ['pantheon', '.ft-icon i'], ['parts', '.card-float'], ['archimedea', '.ar-embers']];
    for (const [f, sel] of both) {
      if (css[f].indexOf('html[data-motion="reduced"] ' + sel) < 0 && css[f].indexOf('[data-motion="reduced"] ' + sel) < 0) problems.push(sel + ': not for "Reduced"');
      if (css[f].indexOf('html[data-motion="auto"] ' + sel) < 0) problems.push(sel + ': not for Windows\'s setting');
    }
    if (!/html\[data-motion="reduced"\] \.gc-box \{ animation: none; \}/.test(css.parts)) problems.push('.gc-box: not for "Reduced"');
    // the scripts ask one question
    const root = document.documentElement, was = root.dataset.motion;
    try {
      root.dataset.motion = 'reduced'; if (!motionStill()) problems.push('"Reduced" is not still');
      root.dataset.motion = 'full'; if (motionStill()) problems.push('"Full" is still');
    } finally { if (was == null) delete root.dataset.motion; else root.dataset.motion = was; }
    const main = read('/js/main.js'), blocks = read('/js/blocks.js');
    if (/behavior: 'smooth'/.test(main)) problems.push('main.js still glides with no check');
    if (blocks.indexOf("if (typeof motionStill === 'function' && motionStill()) {") < 0) problems.push('a mod card\'s text still crawls');
    if (read('/js/boosters.js').indexOf('if (boosterStill()) { clearInterval(boosterState.turn);') < 0) problems.push('the booster icon keeps turning once motion is turned down');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // The desktop: Tab walked into windows stacked behind the front one (worked hidden), Minimise and Close dropped the
  // keyboard to the page's start, the calendar and notifications pop-ups never took it nor gave it back on Escape (and
  // each month button lost it), the right-click menu had no arrow keys, and the bell's own name hid its count.
  T('the desktop\'s windows, pop-ups, menu and bell work by keyboard and say what they hold', () => {
    const src = read('/js/desktop.js'), problems = [];
    const has = (what, s) => { if (src.indexOf(s) < 0) problems.push(what); };
    has('a window behind is not raised when the keyboard reaches it', "win.addEventListener('focusin', () => { if (deskFront() !== id");
    has('Minimise does not hand the keyboard on', 'function deskMinimise(id) { const had = deskHadFocus(id);');
    has('Close does not hand the keyboard on', '  deskSaveSoon();\n  deskFocusAfterGone(had);\n}');
    has('Escape does not give the keyboard back', "if (e.key === 'Escape') deskPopClose(true);");
    has('a pop-up drawn again loses the button in use', "const again = using ? [...node.querySelectorAll('button')]");
    has('Tab out of a pop-up leaves it open', "node.addEventListener('focusout', out);");
    has('the menu has no arrow keys', "const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[ev.key];");
    has('the bell does not say its count', "bell.setAttribute('aria-label', n ? 'Notifications, ' + n + ' new' : 'Notifications')");
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // Kairos's 1999 calendar: the Overrides and POM-2 Settings windows did not close on Escape, did not take the keyboard
  // when they opened, and the page drawn anew put it on the page's start when they opened and closed.
  T('the calendar\'s Overrides and POM-2 Settings windows take the keyboard, close on Escape and give it back', () => {
    const src = read('/js/calendar.js'), problems = [];
    const has = (what, s) => { if (src.indexOf(s) < 0) problems.push(what); };
    has('Overrides: no Escape', "role: 'dialog', 'aria-label': 'Overrides', onkeydown: calendarEscape('overrides', redraw)");
    has('Settings: no Escape', "role: 'dialog', 'aria-label': 'POM-2 Settings', onkeydown: calendarEscape('settings', redraw)");
    has('Overrides: the keyboard is not moved in', "calendarState.overrides = true; redraw(); calendarFocus('.ovw .pom-close');");
    has('Settings: the keyboard is not moved in', "calendarFocus(calendarState.settings ? '.pom-settings .pom-close' : CAL_SETTINGS_APP)");
    has('closing does not give the keyboard back', "calendarFocus(which === 'overrides' ? '.cal-overrides' : CAL_SETTINGS_APP);");
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // The Start menu ("All pages") stayed open over the page when Tab left it: only a press outside closed it.
  T('the Start menu closes when Tab leaves it', () => {
    const src = read('/js/main.js');
    // (bug hunt 7) but not when focus goes to the tour (it shows the menu open) or to a desktop pop-up opened from it
    return src.indexOf("menu.addEventListener('focusout', e => { const to = e.relatedTarget; if (!menu.hidden && to && !menu.contains(to) && !button.contains(to) && !menuKept(to)) toggleMenu(false); });") >= 0 &&
      src.indexOf("const menuKept = n => !!(n.closest && n.closest('#tourRoot, .desk-pop'));") >= 0;
  });

  // The first-run tour offer was reached only by a Tab through the whole app, and Escape did not put it away.
  T('the tour offer takes the keyboard while nothing else has it, and Escape puts it away for now', () => {
    const src = read('/js/tour.js');
    return src.indexOf("offer.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); tourOfferClose(); } });") >= 0
      && src.indexOf("if (!at || at === document.body || at === document.documentElement) { const take = document.getElementById('tourOfferTake');") >= 0;
  });

  // The Helminth screen's invigoration tiles, secretion rings, shard counts and search box take Tab but drew no focus.
  T('the Helminth screen shows where the keyboard is', () => {
    const css = read('/css/pantheon.css');
    return css.indexOf('.gh-invig:focus-visible, .gh-count:focus-visible { outline: 2px solid') >= 0 && css.indexOf('.gh-ring:focus-visible { outline: 2px solid') >= 0 && css.indexOf('.gh-search-box:focus-within { box-shadow:') >= 0;
  });

  // No way past the header: each page began with the brand, the tabs, the world tabs and the boosters.
  T('"Skip to the page" is the first Tab stop and takes the keyboard to the page', () => {
    const html = read('/index.html'), main = read('/js/main.js'), css = read('/css/pantheon.css');
    return /<body>\s*<a class="skip-link" id="skipToPage" href="#main">Skip to the page<\/a>/.test(html)
      && main.indexOf("if (!page.hasAttribute('tabindex')) page.setAttribute('tabindex', '-1');") >= 0 && css.indexOf('.skip-link:focus { top: 8px; }') >= 0;
  });

  // Home's cards that open a page (the Spiral Forecast's card opens a given Spiral, which no other key route does) were
  // sections with a click and nothing else: no Tab stop, no key.
  T('Home\'s cards that open a page take Tab, Enter and Space', () => {
    const src = read('/js/today.js'), css = read('/css/parts.css');
    return src.indexOf("body.classList.contains('today-click') && !body.hasAttribute('tabindex')") >= 0 && src.indexOf("if (e.target === body && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); body.click(); }") >= 0
      && css.indexOf('.today-click:focus-visible {') >= 0;
  });

  // The world tabs' "Switch on" / "Switch off" button was also a toggle: "Switch off, toggle button, pressed".
  T('the world tabs\' "Switch on" / "Switch off" is a plain button', () => read('/js/world-tabs.js').indexOf("el('button', { class: 'world-pick', type: 'button', onclick: e => { e.stopPropagation(); worldTabsSetExtras(!on); } }, on ? 'Switch off' : 'Switch on')") >= 0);

  // The Helminth "remove shard" confirm is a modal over a shade, but Tab left it for the page behind.
  T('the Helminth remove-shard confirm keeps the keyboard inside it', () => read('/js/game-helminth.js').indexOf("else if (e.key === 'Tab') { const btns = [yes, no]") >= 0);

  // The tab rows built by hand (calendar months, Foundry and Mods kinds, relic eras, adversary kinds, Muninn's kinds,
  // Refractory records, Helminth's two tabs, a card's pages) had no arrow keys: a screen reader said "use the arrow
  // keys" and nothing moved. One handler walks every row; a row with keys of its own goes first.
  T('every row of tabs is walked with Left, Right, Home and End', async () => {
    const src = read('/js/main.js');
    const at = src.indexOf("const tab = e.target && e.target.closest ? e.target.closest('[role=\"tab\"]') : null;");
    if (at < 0) throw new Error('no handler');
    const start = src.lastIndexOf("document.addEventListener('keydown', e => {", at), end = src.indexOf('\n  });', at);
    const handler = new Function(src.slice(start + "document.addEventListener('keydown', ".length, end + 4).replace(/\);\s*$/, '').replace(/^/, 'return ') )();
    const picked = [];
    const row = el('div', { role: 'tablist', 'aria-label': 'Made-up' }, ...['A', 'B', 'C'].map(n => el('button', { type: 'button', role: 'tab', onclick: () => picked.push(n) }, n)));
    document.body.append(row);
    try {
      const [a, , c] = row.querySelectorAll('button');
      const press = (t, key) => { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }); Object.defineProperty(e, 'target', { value: t }); handler(e); return e; };
      a.focus(); press(a, 'ArrowLeft');
      if (document.activeElement !== c || picked.join() !== 'C') throw new Error('Left from the first: ' + document.activeElement.textContent + ' / ' + picked.join());
      press(c, 'Home'); if (picked.join() !== 'C,A') throw new Error('Home: ' + picked.join());
      const own = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }); own.preventDefault(); Object.defineProperty(own, 'target', { value: a }); handler(own);
      if (picked.length !== 2) throw new Error('a row\'s own keys were taken over');
    } finally { row.remove(); }
    return true;
  });

  // Athena: a "This week's missions" card that is a gap said so only by its red border, and the best build against each
  // enemy in "Every build" was marked only by an outline and bold, which a screen reader does not say.
  T('Athena says a gap and the best build in words, not by colour and outline alone', () => {
    const src = read('/js/athena.js');
    return src.indexOf("r.best && r.seconds > ATHENA_GAP_SECONDS ? el('div', { class: 'figure-note' }, 'A gap: slower than the gap line') : null,") >= 0
      && src.indexOf("athenaTime(x) + (best[i] === r ? ' \\u2713' : '')") >= 0;
  });

  // Home's goal parts bar told "in hand", "in the Foundry" and "missing" apart by colour alone (gold and orange are
  // close in some themes), and its name counted only the parts in hand.
  T('a goal\'s parts bar tells in hand, in the Foundry and missing apart by shape and in words', () => {
    const src = read('/js/today.js'), css = read('/css/parts.css');
    const fn = new Function('el', 'ganeshaName', fnSrc(src, 'todayParts') + '\nreturn todayParts;')(el, id => id);
    const bar = fn({ children: [{ id: 'a' }, { id: 'b', building: true }, { id: 'c', missing: true }, { id: 'd', missing: true }] });
    const said = bar.getAttribute('aria-label');
    if (said !== '1 of 4 parts in hand, 1 in the Foundry, 2 missing') throw new Error(said);
    return /\.today-parts i\.building \{ background: repeating-linear-gradient/.test(css) && /\.today-parts i \{[^}]*box-shadow: inset 0 0 0 1px/.test(css);
  });

  // Stacked bars (Muninn's "What you own, mastered and not", "Missions by type"): each part's value was only in a tip
  // inside a picture hidden from screen readers, which heard the row's total alone.
  T('a stacked bar row says each part\'s value', () => {
    const box = PantheonCharts.stackedBars([{ label: 'Made-up row', parts: [{ label: 'Mastered', value: 7 }, { label: 'Not mastered', value: 3 }] }], { label: 'Made up' });
    const cell = box.querySelector('.ch-track');
    return cell.getAttribute('role') === 'cell' && cell.getAttribute('aria-label') === 'Mastered 7, Not mastered 3';
  });

  // A link in text was underlined in the faint line colour: it stood out by its colour alone.
  T('a link in text has an underline that is seen', () => /\na \{ color: var\(--accent-hot\); text-decoration-color: color-mix\(in srgb, currentColor 55%, transparent\);/.test(read('/css/pantheon.css')));
})(window.PantheonTest);
