// Pantheon's settings as the page reads and saves them (app/js/main.js, desktop.js, site-browser.js), against a
// made-up helper that does not answer at first, answers late or refuses. The list of things to keep, Home's layout, the
// desktop's windows and the site list are saved whole: a page that has not read them must never save its own over them.
// Sends nothing; everything here is made up. Run: node tests/js/settings-flow.node.js
'use strict';

const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'js', f), 'utf8').replace(/\r\n/g, '\n');
const part = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('not found: ' + from); return src.slice(a, b); };
const main = read('main.js'), desktop = read('desktop.js'), site = read('site-browser.js'), operator = read('hephaestus-operator.js'), focus = read('focus-tree.js'), ganesha = read('ganesha.js'), kairos = read('kairos.js'), companion = read('hephaestus-companion.js');
const code = part(main, 'let settingsFirstAsk = null;', '// Text size (plan 25)') + part(main, '// Saves some settings, shown at once.', '// Settings on one tab')
  + part(desktop, 'function deskSaveSoon()', '// A desktop option changed') + part(site, 'async function siteSave(', 'async function siteModeSave(');
const ok = [], bad = [];
const check = (name, good, note) => (good ? ok : bad).push(name + (good ? '' : ': ' + JSON.stringify(note === undefined ? null : note)));
const turn = () => new Promise(r => setImmediate(r));

// One page and its helper: `kept` is the settings file; `down` fails every call; `hold` keeps the saves' answers back.
function page(kept) {
  const h = { kept, down: false, hold: null, posts: [], timers: [], looks: [] };
  const box = { console, TOKEN: 't', userSettings: { theme: 'first' }, settingsLoaded: false, windowInfo: null, current: 'home', show() {}, drawTextSize() {}, siteSettingsDraw() {},
    siteUi: { note: '' }, desk: { on: true, d: 'made windows', saveTimer: 0 }, PantheonDesktop: { save: d => d }, document: { getElementById: () => null }, el: () => null,
    setTimeout: (f, ms) => { h.timers.push({ f, ms }); return h.timers.length; }, clearTimeout: n => { if (n) h.timers[n - 1] = null; } };
  box.applyTheme = () => h.looks.push(Object.assign({}, box.userSettings));
  box.api = async (address, o) => {
    if (h.down) throw new Error('Failed to fetch');
    if (!o) return { settings: JSON.parse(JSON.stringify(h.kept)) };
    const body = JSON.parse(o.body); h.posts.push(body);
    if (body.theme === 'refused') { if (h.hold) await h.hold.shift(); throw new Error('HTTP 409'); }
    Object.assign(h.kept, body);
    const answer = { settings: JSON.parse(JSON.stringify(h.kept)) };
    if (h.hold) await h.hold.shift();
    return answer;
  };
  box.siteAsk = (a, body) => box.api(a, { body: JSON.stringify(body) });
  vm.createContext(box); vm.runInContext(code, box);
  h.box = box; h.wait = async () => { const t = h.timers.filter(Boolean); h.timers = []; for (const x of t) x.f(); for (let i = 0; i < 6; i++) await turn(); };
  return h;
}
const full = () => ({ theme: 'mine', keep: ['Made One', 'Made Two'], home: 'my home', desktop: 'my windows', siteBrowser: [{ name: 'Made', url: 'https://example.com' }], layout: 'desktop' });

(async () => {
  for (const [key, mine] of [['keep', ['Made Three']], ['home', 'a new home'], ['desktop', 'new windows']]) {
    const h = page(full()); h.down = true; await h.box.loadSettings(); h.down = false;
    await h.box.saveSettings({ [key]: mine });
    check(key + ': made before the settings were read, it is not saved over the kept one', JSON.stringify(h.kept[key]) === JSON.stringify(full()[key]), h.kept[key]);
    check(key + ': the settings are read by then, and the page says so', h.box.userSettings.theme === 'mine' && !!vm.runInContext('settingsNote', h.box), h.box.userSettings);
    await h.box.saveSettings({ [key]: mine });
    check(key + ': made again, it is saved', JSON.stringify(h.kept[key]) === JSON.stringify(mine), h.kept[key]);
  }
  { const h = page(full()); h.down = true; await h.box.loadSettings(); h.down = false;
    await h.box.siteSave([{ name: 'New', url: 'https://example.org' }], null);
    check('sites: a list made before the settings were read is not saved', h.kept.siteBrowser[0].name === 'Made' && !!h.box.siteUi.note, h.kept.siteBrowser); }
  { const h = page(full()); h.down = true; await h.box.loadSettings();
    check('start: settings that could not be read do not count as read', h.box.settingsLoaded === false);
    await h.wait(); h.down = false; await h.wait();
    check('start: they are asked for again until they are read', h.box.settingsLoaded === true && h.box.userSettings.theme === 'mine', h.box.userSettings);
    check('start: and not after that', h.timers.filter(Boolean).length === 0); }
  { const h = page(full()); h.down = true; await h.box.loadSettings(); h.down = false; await h.box.saveSettings({ theme: 'other' });
    check('one value on its own is saved all the same, and nothing else with it', h.kept.theme === 'other' && h.kept.home === 'my home' && h.posts.length === 1, h.posts); }
  { // A refused save, answered after a later one that was kept.
    const h = page(full()); await h.box.loadSettings(); let open; h.hold = [new Promise(r => { open = r; }), null];
    const first = h.box.saveSettings({ theme: 'refused' }); await h.box.saveSettings({ motion: 'still' }); open(); await first;
    check('two at once: a refused one takes back only its own change', h.box.userSettings.motion === 'still' && h.box.userSettings.theme === 'mine', h.box.userSettings); }
  { // The first one's answer comes while the second is still on its way.
    const h = page(full()); await h.box.loadSettings(); let open; h.hold = [null, new Promise(r => { open = r; })];
    const first = h.box.saveSettings({ keep: ['A'] }), second = h.box.saveSettings({ keep: ['A', 'B'] }); await first;
    check('two at once: the first answer does not take back the second change', h.box.userSettings.keep.join() === 'A,B', h.box.userSettings.keep); open(); await second; }
  { const h = page(full()); await h.box.loadSettings(); h.down = true; await h.box.deskSaveNow(); h.down = false; await h.box.deskSaveNow();
    check('desktop: windows that could not be saved are saved at the next look', h.kept.desktop === 'made windows', h.kept.desktop); }
  // The benches (Operator and Amp, Focus plans): the helper's copy wins, the browser's older one is handed over only when
  // the helper has none, and never because the helper's could not be read.
  const benches = kept => {
    const h = { kept, down: false, posts: [], hold: null, store: {}, switched: [], account: 'one' };
    const box = { console, account: null, weakNodeFields: o => o, PantheonFocusPlan: { cleanPlans: p => p || {} },
      PantheonAccountStorage: { name: b => b + '|' + h.account, onSwitch: f => h.switched.push(f) }, localStorage: { getItem: k => (k in h.store ? h.store[k] : null), setItem: (k, v) => { h.store[k] = v; } },
      api: async () => { if (h.down) throw new Error('HTTP 503'); const given = JSON.parse(JSON.stringify(h.kept)); if (h.hold) await h.hold; return { benches: given }; }, postJson: async (a, b) => { h.posts.push(b.bench); h.kept[b.bench] = b.value; } };
    h.start = () => { vm.createContext(box); vm.runInContext(part(operator, "const OPERATOR_KEY", 'function operatorForgeClear()') + part(focus, 'const FOCUS_PLAN_KEY', '// The ways to count for a school'), box); return h; };
    h.look = async () => { box.operatorForgeFromHelper(); box.focusPlanFromHelper(); for (let i = 0; i < 6; i++) await turn(); };
    h.shown = () => vm.runInContext('operatorForge.prism + "/" + Object.keys(focusPlanState.plans).join()', box);
    h.old = () => { h.store['pantheon.operator|one'] = JSON.stringify({ prism: 'Old Prism' }); h.store['pantheon.focusPlans|one'] = JSON.stringify({ plans: { Old: {} } }); return h; };
    return h;
  };
  const newer = () => ({ operator: { prism: 'New Prism' }, focus: { plans: { New: {} } } });
  { const h = benches(newer()).old().start(); h.down = true; await h.look(); h.down = false; await h.look();
    check('benches: a first read that fails saves nothing over the kept ones, and they are read at the next look', h.posts.length === 0 && h.shown() === 'New Prism/New', [h.posts, h.shown()]); }
  { const h = benches({ operator: null, focus: null }).old().start(); await h.look();
    check('benches: with none kept, the browser\'s are handed over', h.posts.join() === 'operator,focus' && h.kept.operator.prism === 'Old Prism', h.posts); }
  { const h = benches(newer()).start(); let open; h.hold = new Promise(r => { open = r; }); await h.look();
    h.account = 'two'; for (const f of h.switched) f(); h.hold = null; h.kept = { operator: { prism: 'Second' }, focus: { plans: { Second: {} } } }; open(); await h.look(); await h.look();
    check('benches: an answer for the account left is not taken for the new one', h.shown() === 'Second/Second' && !/New/.test(JSON.stringify(h.store)), [h.shown(), h.store]); }
  // The goals (ganesha.js): a reading that failed is not "no goals", and an answer for the account left is not the new one's.
  { const h = { down: true, goals: [{ id: 'g1' }], timers: [], switched: [], hold: null, drawn: 0 };
    const box = { console, plainProblem: (t, e) => t + e.message, ganeshaRedraw: () => { h.drawn++; }, shared: (k, f) => f(), clearTimeout() {}, setTimeout: (f, ms) => { h.timers.push({ f, ms }); return h.timers.length; },
      PantheonAccountStorage: { onSwitch: f => h.switched.push(f) }, api: async () => { if (h.down) throw new Error('HTTP 503'); const given = h.goals; if (h.hold) await h.hold; return { goals: given }; } };
    vm.createContext(box); vm.runInContext(part(ganesha, 'let ganeshaGoals = null;', 'let ganeshaIndex') + part(ganesha, 'async function loadGaneshaGoals()', 'function ganeshaRedraw()'), box);
    const now = () => vm.runInContext('[goalsRead(), (ganeshaGoals || []).map(g => g.id).join(), !!ganeshaMessage].join("/")', box);
    await box.loadGaneshaGoals(); const failed = now(), waits = [];
    for (let i = 0; i < 6; i++) { const t = h.timers.shift(); waits.push(t.ms); t.f(); for (let j = 0; j < 4; j++) await turn(); }
    h.down = false; h.timers.shift().f(); for (let j = 0; j < 4; j++) await turn();
    check('goals: a failed reading counts as unread, is made again ever more slowly, and then all is well', failed === 'false//true' && waits.join() === '5000,15000,45000,135000,300000,300000' && now() === 'true/g1/false' && h.drawn === 1 && !h.timers.length, [failed, waits, now(), h.drawn]);
    let open; h.hold = new Promise(r => { open = r; }); const late = box.loadGaneshaGoals(); h.goals = [{ id: 'g2' }]; for (const f of h.switched) f(); h.hold = null; open(); await late;
    check('goals: an answer for the account left is asked for again', now() === 'true/g2/false', now()); }
  // The phone alerts (kairos.js): a checklist that could not be read shows them as off, and that is never what is saved. The
  // three controls take what they save from kairosPhoneKept.
  { const h = { down: true }, box = { console, plainProblem: (t, e) => t + e.message, api: async () => { if (h.down) throw new Error('HTTP 503'); return { state: { phone: { on: true, topic: 'made-up-topic' } } }; } };
    vm.createContext(box); vm.runInContext("let kairosState = null, kairosMessage = '', kairosPhoneNote = '';" + part(kairos, 'async function loadKairosState()', '// (bug hunt 4, BH4-20)'), box);
    await box.loadKairosState(); const unread = await box.kairosPhoneKept(), note = vm.runInContext('kairosPhoneNote', box); h.down = false; const read = await box.kairosPhoneKept();
    const saves = kairos.split('\n').filter(l => l.includes("postJson('/api/kairos/phone'")).length, asks = kairos.split('const phone = await kairosPhoneKept();').length - 1;
    check('phone alerts: unread, nothing is given to save; read, the kept ones are', unread === null && /nothing was changed/.test(note) && read.on === true && read.topic === 'made-up-topic' && saves === 3 && asks === 3, [unread, note, read, saves, asks]); }
  // A companion's weapon build saved again (hephaestus-companion.js) keeps what its bench doesn't show, also when the list of
  // builds has been let go meanwhile (the planner does after its own save); while that can't be read, nothing is saved.
  { const h = { down: false, posts: [] }, saved = { id: 'b1', name: 'Made', notes: 'mine', riven: { made: 1 } };
    const box = { console, forgeBuilds: null, state: { wbuildId: 'b1', wname: 'Made', wmsg: '' }, weaponOf: () => ({ uniqueName: 'w' }), isBeast: () => false, newBuildId: () => 'b2', redraw() {}, formatLocalMinute: () => 'now', weaponBuildSaved: (w, id, name) => ({ id, name, notes: '', riven: null }),
      C: () => ({ keepWeaponBuild: (old, b) => Object.assign({}, b, old ? { notes: old.notes, riven: old.riven } : {}) }), loadForgeBuilds: async () => { box.forgeBuilds = h.down ? null : [saved]; }, postJson: async (a, b) => { h.posts.push(b); return { build: { savedAt: 1 } }; } };
    vm.createContext(box); vm.runInContext(part(companion, 'const saveWeaponBuild = async', '// A saved weapon build onto the bench').replace('const saveWeaponBuild', 'var saveWeaponBuild'), box);
    h.down = true; await box.saveWeaponBuild({}, false); const none = h.posts.length, why = box.state.wmsg; h.down = false; await box.saveWeaponBuild({}, false);
    check('companion weapon build: saved again, its notes and Riven stay though the list was let go', none === 0 && /^Not saved/.test(why) && h.posts.length === 1 && h.posts[0].notes === 'mine' && !!h.posts[0].riven, [none, why, h.posts]); }
  for (const b of bad) console.log('FAIL ' + b);
  console.log('settings flow: ' + ok.length + ' passed, ' + bad.length + ' failed');
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
