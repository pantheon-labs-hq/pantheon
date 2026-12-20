// Tests for loading the wiki files (2026-12-20, catalogue load): one reading at a time (two callers at start share it),
// every file asked for at once, a missing optional file harmless. loadWiki and loadWikiNow are read from app/js/main.js
// and run against made-up answers given by hand: no helper, no network, and none of the page's engine modules (each is
// undefined in the made-up scope, so nothing global is changed).
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };
  const src = read('/js/main.js');
  const from = src.indexOf('const WIKI_FILES = ['), to = src.indexOf('\n}\n', src.indexOf('async function loadWikiNow()'));
  const code = from >= 0 && to > from ? src.slice(from, to + 2) : '';
  const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };

  function world(missing) {
    const asked = [];
    const S = {
      wiki: null, fetch: name => new Promise(res => asked.push({ name: String(name).replace('/data/wiki/', ''), answer: res })),
      PantheonDrops: { applyEnemyCorrections: e => e },
      PantheonAttacks: undefined, PantheonWeapon: undefined, PantheonUnlocks: undefined, kairosWikiActs: undefined, gmUseConclave: undefined, forgeWikiAlias: undefined
    };
    S.fns = new Function('S', 'with (S) { ' + code + '\nreturn { loadWiki, WIKI_FILES }; }')(new Proxy(S, { has: (t, k) => k in t }));
    S.asked = asked;
    S.answerAll = () => { for (const a of asked.splice(0)) a.answer(missing && missing.includes(a.name) ? { ok: false, status: 404 } : { ok: true, json: async () => ({ data: { from: a.name } }) }); };
    return S;
  }

  T('wiki load: every file the loading uses is in WIKI_FILES, asked for at once', () => {
    if (!code) return 'loadWiki not found in main.js';
    const body = code.slice(code.indexOf('async function loadWikiNow()'));
    const used = [...new Set((body.match(/get\('([a-z-]+\.json)'\)/g) || []).map(x => x.slice(5, -2)))].sort();
    const listed = world().fns.WIKI_FILES.slice().sort();
    return used.length >= 27 && JSON.stringify(used) === JSON.stringify(listed);
  });

  T('wiki load: two callers at start share one reading: each file asked once, all before any answer; both get the same wiki', async () => {
    if (!code) return 'loadWiki not found in main.js';
    const S = world();
    const a = S.fns.loadWiki(), b = S.fns.loadWiki();
    await settle();
    const n = S.asked.length, names = new Set(S.asked.map(x => x.name));
    if (n !== S.fns.WIKI_FILES.length || names.size !== n) return 'asked ' + n + ' (' + names.size + ' different) before any answer';
    S.answerAll();
    const [wa, wb] = await Promise.all([a, b]);
    await settle();
    if (S.asked.length) return 'asked again: ' + S.asked.length;
    if (wa !== wb || wa.failed || wa.damage.from !== 'damage-types.json') return 'not one good wiki';
    // once read, it is given at once without asking
    const wc = await S.fns.loadWiki();
    await settle();
    return wc === wa && S.asked.length === 0;
  });

  T('wiki load: a missing optional file is harmless (the rest is read); a missing main file gives the failed wiki, as before', async () => {
    if (!code) return 'loadWiki not found in main.js';
    const S = world(['weapon-attacks.json', 'gear.json', 'changes.json']);
    const p = S.fns.loadWiki();
    await settle(); S.answerAll();
    const w = await p;
    if (w.failed || w.gear !== null || w.changes !== null || w.modular.from !== 'modular.json') return 'optional missing: ' + JSON.stringify({ failed: w.failed, gear: w.gear, changes: w.changes });
    const F = world(['enemies.json']);
    const q = F.fns.loadWiki();
    await settle(); F.answerAll();
    const f = await q;
    return f.failed === true && F.asked.length === 0;
  });
})(window.PantheonTest);
