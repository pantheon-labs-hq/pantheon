// (after 0.1.92) Mimir's expected changes when the helper could not read the player's own list, or refuses a save (503):
// expectedLoad, expectedSave and expectedDraw from app/js/expected-changes.js, run here with a made-up helper. Nothing
// is sent anywhere.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const mineOf = (...texts) => ({ items: texts.map((t, i) => ({ id: 'made-up-' + i, update: 'Made up', text: t, kind: 'other', source: '', url: '', look: '', addedAt: 1 })), marks: {} });

  // The page's file with stand-ins for what it calls. answers: what GET /api/expected gives, in order (the last again).
  const pageWith = (answers, post) => {
    const asked = { gets: 0, posts: [] };
    const api = () => Promise.resolve(answers[Math.min(asked.gets++, answers.length - 1)]);
    const fetchFake = (url, o) => { const body = JSON.parse(o.body); asked.posts.push(body); const r = post(body); return Promise.resolve({ ok: r.status === 200, status: r.status, json: () => Promise.resolve(r.body) }); };
    const make = new Function('el', 'api', 'fetch', 'TOKEN', 'panelState', 'plainDetails', 'formatLocal', read('/js/expected-changes.js') +
      '\nreturn { load: expectedLoad, draw: expectedDraw, save: expectedSave };');
    const page = make(el, api, fetchFake, 'made-up', () => el('p', {}, 'state'), (k, t, f) => el('div', {}, f), () => 'made-up time');
    return { page, asked, box: document.createElement('div') };
  };

  T('Expected changes (after 0.1.92): a list the helper could not read is said to be so, never shown as if the entries were gone', async () => {
    const held = pageWith([{ shipped: { items: [] }, mine: mineOf(), base: 'refused' }], null);
    await held.page.load(); held.page.draw(held.box);
    const free = pageWith([{ shipped: { items: [] }, mine: mineOf('One'), base: 'm1' }], null);
    await free.page.load(); free.page.draw(free.box);
    if (!held.box.querySelector('[data-expected-held]')) throw new Error('nothing said while the list is held');
    if (free.box.querySelector('[data-expected-held]')) throw new Error('said when the list was read');
    return true;
  });

  T('Expected changes (after 0.1.92): a refused save asks for the list again at once, draws it with its buttons on, keeps what was typed and says why; the next save carries the new mark', async () => {
    const p = pageWith([{ shipped: { items: [] }, mine: mineOf('One'), base: 'm1' }, { shipped: { items: [] }, mine: mineOf('One', 'Two'), base: 'm2' }],
      body => body.base === 'm2' ? { status: 200, body: { shipped: { items: [] }, mine: mineOf('One', 'Two', 'Three'), base: 'm3' } } : { status: 503, body: { error: 'Made-up refusal' } });
    await p.page.load(); p.page.draw(p.box);
    p.box.querySelector('.expected-form input').value = 'Typed';
    p.box.querySelectorAll('li button').forEach(b => { b.disabled = true; });
    await p.page.save(mineOf('One', 'Typed'), p.box);
    const problems = [];
    if (p.asked.gets !== 2) problems.push('asked ' + p.asked.gets + ' times, not 2');
    if (p.box.querySelectorAll('li').length !== 2) problems.push('the list drawn is not the new one');
    if (Array.from(p.box.querySelectorAll('button')).some(b => b.disabled)) problems.push('a button is left off');
    if (p.box.querySelector('.expected-form input').value !== 'Typed') problems.push('what was typed is gone');
    if (!/Not saved: Made-up refusal/.test(p.box.textContent)) problems.push('the reason is not said');
    await p.page.save(mineOf('One', 'Two', 'Three'), p.box);
    if (p.asked.posts.map(b => b.base).join() !== 'm1,m2') problems.push('marks sent: ' + p.asked.posts.map(b => b.base).join());
    if (p.box.querySelectorAll('li').length !== 3 || /Not saved/.test(p.box.textContent)) problems.push('the second save is not drawn');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
