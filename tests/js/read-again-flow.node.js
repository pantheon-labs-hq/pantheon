// The lists a page reads once (saved builds, loadouts, history, records, your calls on rewards, Metis' trail), against a
// made-up helper that misses an answer: the page must know that the list could not be read, keep what it had for the
// same account, and read it again by itself. Runs the real functions from app/js; everything here is made up.
// Sends nothing. Run: node tests/js/read-again-flow.node.js   (exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'js', f), 'utf8').replace(/\r\n/g, '\n');
const part = (src, from, to) => { const a = src.indexOf(from), b = a < 0 ? -1 : src.indexOf(to, a + from.length); if (b < 0) throw new Error('not found: ' + from); return src.slice(a, b); };
const fn = (src, head) => { const a = src.indexOf(head), line = a < 0 ? '' : src.slice(a, src.indexOf('\n', a)); if (!line) throw new Error('not found: ' + head); return /\}$/.test(line) && !/\{$/.test(line) ? line + '\n' : part(src, head, '\n}\n') + '\n}\n'; };
const ok = [], bad = [];
const check = (name, good, note) => (good ? ok : bad).push(name + (good ? '' : ': ' + JSON.stringify(note === undefined ? null : note)));
const turns = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
const main = read('main.js');

function page() {
  const h = { down: new Set(), answers: {}, timers: [], shown: [] };
  const box = { console, h, current: 'home', meta: { key: 'one', importedAt: 1 }, document: { activeElement: null }, show: p => h.shown.push(p),
    setTimeout: (f, ms) => { h.timers.push({ f, ms }); return h.timers.length; }, clearTimeout: n => { if (n && h.timers[n - 1]) h.timers[n - 1].f = null; },
    frameForge: { message: '' }, frameBuilds: null, forgeBuilds: null, forgeBuildsFailedAt: 0, gearBuilds: null, pantheonLoadouts: null, seshatHistory: null, seshatHistoryFor: null,
    janusData: { for: null, history: null, copies: null, busy: false }, cephalonTrail: { list: null, total: 0, file: '', loading: false },
    missionChecksFor: null, missionChecksOk: {}, rewardCallsFor: null, rewardCalls: {} };
  box.currentAccountMeta = () => box.meta;
  box.api = async address => { const name = address.split('?')[0]; await null; if (h.down.has(name)) throw new Error('HTTP 503'); return JSON.parse(JSON.stringify(h.answers[address] || h.answers[name] || {})); };
  vm.createContext(box);
  const kept = main.includes('const readsFailed') ? part(main, 'const readsFailed', '// Draws a page again after such a read') + fn(main, 'function readShow(') : 'const readFailed = () => false;';
  vm.runInContext([kept, fn(read('hephaestus.js'), 'async function loadForgeBuilds('), fn(read('hephaestus-frame.js'), 'async function loadFrameBuilds('), fn(read('hephaestus-companion.js'), 'async function loadGearBuilds('), fn(read('hephaestus-loadout.js'), 'async function loadPantheonLoadouts('),
    fn(read('seshat.js'), 'async function loadSeshatHistory('), fn(read('janus.js'), 'async function janusLoad('), fn(read('cephalon.js'), 'async function cephalonTrailLoad('),
    fn(main, 'function loadMissionChecks('), fn(main, 'function loadRewardCalls('), 'var failed = n => readFailed(n);'].join('\n'), box);
  // The next waiting read, now; gives its wait.
  h.next = async () => { const t = h.timers.filter(x => x.f).pop(); if (!t) return 0; const f = t.f; t.f = null; f(); await turns(); return t.ms; };
  return { h, box };
}

(async () => {
  const lists = [
    ['frameBuilds', '/api/framebuilds', { builds: [{ id: 'a' }] }, b => b.loadFrameBuilds(), b => b.frameBuilds],
    ['forgeBuilds', '/api/builds', { builds: [{ id: 'a' }] }, b => b.loadForgeBuilds(), b => b.forgeBuilds || []],
    ['gearBuilds', '/api/gearbuilds', { builds: [{ id: 'a' }] }, b => b.loadGearBuilds(), b => b.gearBuilds],
    ['loadouts', '/api/loadouts', { loadouts: [{ id: 'a' }] }, b => b.loadPantheonLoadouts(), b => b.pantheonLoadouts],
    ['seshatHistory', '/api/account/history', { history: [{ at: 1 }] }, b => b.loadSeshatHistory(b.meta), b => b.seshatHistory],
    ['trail', '/api/cephalon/trail', { entries: [{ at: 1 }], total: 1 }, b => b.cephalonTrailLoad(), b => b.cephalonTrail.list],
    ['missionChecks', '/api/missionchecks', { ok: { m: 1 } }, b => b.loadMissionChecks(), b => Object.keys(b.missionChecksOk)],
    ['rewardCalls', '/api/rewardcalls', { calls: { w: 1 } }, b => b.loadRewardCalls(), b => Object.keys(b.rewardCalls)]
  ];
  for (const [name, address, answer, load, got] of lists) {
    const { h, box } = page();
    h.answers[address] = answer; h.down.add(address);
    await load(box); await turns();
    check(name + ': a missed answer is known as one', box.failed(name));
    const first = await h.next(), second = await h.next();
    check(name + ': read again, each time after a longer wait', first >= 10000 && second > first && box.failed(name), [first, second]);
    h.down.clear(); await h.next();
    check(name + ': there by itself once the helper answers', !box.failed(name) && got(box).length === 1 && !h.timers.some(t => t.f), got(box));
  }
  { const { h, box } = page();
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) { h.down.add('/api/framebuilds'); if (n === 1) await box.loadFrameBuilds(); else await h.next(); }
    check('never waits longer than five minutes', await h.next() === 300000); }
  { const { h, box } = page();
    h.answers['/api/framebuilds'] = { builds: [{ id: 'a' }] }; h.down.add('/api/framebuilds'); await box.loadFrameBuilds(); h.down.clear();
    box.current = 'hephaestus'; box.document.activeElement = { tagName: 'INPUT' }; await h.next();
    check('a page being typed on is not drawn again', h.shown.length === 0 && box.frameBuilds.length === 1, h.shown); }
  { const { h, box } = page();
    h.answers['/api/account/history'] = { history: [{ at: 1 }, { at: 2 }] }; h.answers['/api/account/profile-stats'] = { copies: [{ at: 1 }] };
    await box.janusLoad(box.meta); box.meta = { key: 'one', importedAt: 2 }; h.down.add('/api/account/history'); await box.janusLoad(box.meta);
    check('records: this account\'s earlier history stays when one read is missed', box.janusData.history.length === 2 && box.failed('janus'), box.janusData);
    h.down.clear(); await h.next();
    check('records: whole again by itself', !box.failed('janus') && box.janusData.history.length === 2);
    h.down.add('/api/account/history'); box.meta = { key: 'two', importedAt: 1 }; await box.janusLoad(box.meta);
    check('records: another account never gets them', box.janusData.history.length === 0 && box.failed('janus'), box.janusData); }
  { const { h, box } = page();
    h.answers['/api/rewardcalls?key=one'] = { calls: { mine: 1 } }; h.down.add('/api/rewardcalls'); box.loadRewardCalls(); await turns();
    h.down.clear(); box.meta = { key: 'two', importedAt: 1 }; box.loadRewardCalls(); await turns(); await h.next();
    check('reward calls: a waiting read never brings the account before', Object.keys(box.rewardCalls).length === 0 && box.rewardCallsFor === 'two', box.rewardCalls); }
  // Bragi's list of creators: an answer that is no list is said to be unread and read again; Try again asks at once.
  { const { h, box } = page(), src = read('videos.js'); let list = null;
    Object.assign(box, { vids: { creators: null }, videosRedraw: () => {}, fetch: async () => (list ? { ok: true, json: async () => list } : { ok: false }) });
    vm.runInContext(fn(src, 'function videosCreatorsLoad('), box); box.videosCreatorsLoad(); await turns();
    const said = box.vids.creators.problem === true && box.failed('creators'); list = { creators: [{ id: 'a' }] }; await h.next();
    check('creators: a list that could not be read is said to be so and read again', said && box.vids.creators.creators.length === 1 && !box.failed('creators'), box.vids.creators);
    check('videos: Try again asks at once', !/videosRefresh\(\) \}, 'Try again'/.test(src)); }
  // The look a public profile shows is only ever the account's own, and a newer profile is read.
  { const src = read('looks.js'), { h, box } = page();
    box.PantheonAccountShare = { cleanLooks: l => l || [] }; box.meta = { key: 'one', profileAt: 1 };
    vm.runInContext(part(src, 'let looksProfile =', '// (Looks, steps 4 and 5)'), box);
    h.answers['/api/account/file'] = { equippedLooks: [{ item: 'x' }] };
    const now = () => vm.runInContext("typeof looksProfileNow === 'function' ? looksProfileNow() : looksProfile.list", box);
    await box.looksProfileList(); const mine = now(); box.meta = { key: 'two', profileAt: 1 };
    check('looks: another account never gets the look of the one before', mine.length === 1 && now() === null, now());
    h.answers['/api/account/file'] = { equippedLooks: [{ item: 'x' }, { item: 'y' }] }; box.meta = { key: 'one', profileAt: 1 }; await box.looksProfileList(); h.answers['/api/account/file'] = { equippedLooks: [] };
    box.meta = { key: 'one', profileAt: 2 }; const newer = await box.looksProfileList();
    check('looks: a newer profile is read', newer.length === 0, newer); }
  // Thoth, Athena and Omoikane work a build out again when it was changed, not only when the number of mods or items is.
  { const src = read('omoikane.js'), box = { account: null };
    vm.createContext(box); vm.runInContext(part(src, 'const omoikaneMarks', '// A config on an owned weapon'), box);
    const acc = (rank, xp, mod) => ({ mods: [{ type: 'm', rank: 3 }], arsenal: [{ id: 'g', type: 'gun', rank, xp, builds: [{ config: 0, mods: [{ type: mod, rank: 3 }] }] }] });
    const of = (a, savedAt) => { box.account = a; return box.omoikaneBuildsMark([{ key: 's|1', saved: { savedAt } }, { key: 'e|g|0' }]); }, first = of(acc(30, 1, 'm'), 5);
    check('builds: a saved build kept again or a config fitted anew is worked out again; more affinity alone is not', of(acc(30, 9, 'm'), 5) === first && of(acc(30, 1, 'm'), 6) !== first && of(acc(30, 1, 'other'), 5) !== first && of(acc(29, 1, 'm'), 5) !== first && of(null, 5) !== first);
    check('builds: Thoth, Athena and the comparison go by that mark', ['thoth.js', 'athena.js', 'omoikane.js'].every(f => !/account\.mods\.length/.test(read(f)) && /omoikaneBuildsMark\(/.test(read(f)))); }
  for (const b of bad) console.log('FAIL ' + b);
  console.log('read again flow: ' + ok.length + ' passed, ' + bad.length + ' failed');
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
