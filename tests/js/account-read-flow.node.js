// What a missed answer of the helper does to the account on the page (refreshAccountsNow in app/js/main.js): the
// missions, the account and its Helminth logs stay, and what failed is asked for again (2026-12-27). Made-up answers,
// no network, nothing kept. Run: node tests/js/account-read-flow.node.js   (exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'js', 'main.js'), 'utf8').replace(/\r/g, '');
const from = src.indexOf("let accountsSignature = '';"), to = src.indexOf('// (Bug hunt 2, BH2-008) A file that is not JSON');
if (from < 0 || to < from) { console.error('refreshAccountsNow was not found in main.js'); process.exit(1); }
const code = src.slice(from, to);
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' :: ' + JSON.stringify(detail))); };

function page() {
  const p = { fail: {}, asked: [], shown: 0, key: 'k1', now: 1000000 };
  const answer = url => {
    if (url === '/api/accounts') return { current: p.key, accounts: [{ key: 'k1', importedAt: 1 }, { key: 'k2', importedAt: 1 }] };
    const key = (/key=(k\d)/.exec(url) || [])[1];
    if (url.startsWith('/api/eelog')) return { setting: 'on', sessions: [] };
    if (url.startsWith('/api/missions')) return { missions: [{ id: key + 'm1' }, { id: key + 'm2' }] };
    if (url === '/api/relic-reads') return { reads: [{ round: 1 }] };
    if (url.startsWith('/api/account/kill-check')) return { games: { [key + 'm1']: { kills: 5 } } };
    if (url.startsWith('/api/account/mission-tallies')) return { rows: [{ endedAt: 5 }] };
    if (url.startsWith('/api/account/baseline')) return {};
    if (url.startsWith('/api/account/record')) return { record: null };
    if (/name=inventory/.test(url)) return { of: key };
    if (/name=infusions/.test(url)) return [{ at: 1 }];
    if (/name=feedings/.test(url)) throw new Error('HTTP 404');
    throw new Error('not expected: ' + url);
  };
  const api = async url => { p.asked.push(url); for (const [part, on] of Object.entries(p.fail)) if (on && url.includes(part)) throw new Error('HTTP 503'); return answer(url); };
  const clock = class extends Date { static now() { return p.now; } };
  const c = p.c = vm.createContext({ console, api, apiKept: api, Date: clock, setTimeout, current: 'home', show: () => { p.shown++; }, dataStatus: { current: { build: 'b1' } }, loadCatalogue: async () => [], baselineAgainReset() { },
    accountProfileOnly: () => false, userSettings: { deCheck: 'off', deFill: 'off' }, guessedName: '', pricedPurchases: () => ({ rows: [] }), sinceItemId: x => x, PantheonActive: { every() { } },
    PantheonPlay: { apart: missions => ({ missions, stays: [] }), tidy: m => m, keptKills: (all, games) => games },
    PantheonAccount: { gainsSince: () => ({ items: [], unmatched: [] }), withItems: inv => ({ inv, notes: [] }), withEeLog: inv => ({ inv, applied: {} }), buildAccount: inv => ({ of: inv.of, arsenal: [] }) } });
  vm.runInContext('let accountsStatus = null, accountPlay = null, accountPlayAsked = false, accountPlayKey = null, accountMissions = [], accountStays = [], killGames = {}, relicReadsKept = [], missionTallies = [], accountBaseline = null, '
    + 'account = null, accountInventory = null, accountInventoryNow = null, accountRecord = null, accountLoadedFor = null, accountSince = null, accountEeApplied = null, accountHistory = [], accountHistoryKey = null, accountInfusionLog = [], accountFeedingLog = [], catalogueById = new Map();\n'
    + 'function currentAccountMeta() { return accountsStatus ? accountsStatus.accounts.find(a => a.key === accountsStatus.current) : null; }\n' + code, c);
  p.run = x => vm.runInContext(x, c);
  p.look = async ms => { p.now += ms == null ? 10000 : ms; await p.run('refreshAccountsNow()'); };
  return p;
}

(async () => {
  let p = page();
  await p.look();
  check('the account and its missions are read', p.run('account.of') === 'k1' && p.run('accountMissions.length') === 2 && p.run('accountInfusionLog.length') === 1 && p.run('accountFeedingLog.length') === 0);
  p.fail['/api/accounts'] = true;
  await p.look();
  check('a missed answer about the accounts leaves the page as it is', p.run('!!account && accountMissions.length === 2 && !!accountsStatus'), p.run('[!!account, accountMissions.length]'));
  p.fail['/api/accounts'] = false;

  for (const part of ['/api/missions', '/api/relic-reads', '/api/account/kill-check', '/api/account/mission-tallies', '/api/eelog']) p.fail[part] = true;
  await p.look(61000);
  const kept = () => p.run('[accountMissions.length, relicReadsKept.length, Object.keys(killGames).length, missionTallies.length, accountPlay ? 1 : 0].join()');
  check('missed answers about the missions leave them on the page', kept() === '2,1,1,1,1', kept());
  p.fail = { '/api/account/mission-tallies': true };
  await p.look();
  p.fail = {}; p.asked.length = 0;
  await p.look();
  check('and they are asked for again at the next look', p.asked.some(u => u.includes('mission-tallies')), p.asked);
  p.asked.length = 0;
  await p.look();
  check('but not once they are read', !p.asked.some(u => u.includes('mission-tallies')), p.asked);

  p.key = 'k2'; p.fail = { 'name=inventory': true, '/api/missions': true };
  await p.look();
  check('another account never shows the last one\'s things', p.run('account === null && accountMissions.length === 0 && accountProblem !== ""'), p.run('[account, accountMissions]'));
  p.fail = {};
  await p.look();
  check('an account that could not be read is read again', p.run('account && account.of') === 'k2' && p.run('accountProblem') === '', p.run('accountProblem'));
  const shown = p.shown;
  for (let i = 0; i < 5; i++) await p.look();
  check('with nothing new the page is not drawn again', p.shown === shown, p.shown - shown);

  p = page(); p.fail = { 'name=inventory': true };
  let tries = 0;
  for (let i = 0; i < 60; i++) { p.asked.length = 0; await p.look(); if (p.asked.some(u => /name=inventory/.test(u))) tries++; }
  check('one that never can is tried less and less often', tries >= 4 && tries <= 8, tries);

  p = page(); await p.look();
  p.fail = { 'name=infusions': true }; p.run('accountLoadedFor = "older"; accountsSignature = "";');
  await p.look();
  check('a Helminth log that could not be read stays as it was', p.run('accountInfusionLog.length') === 1 && p.run('account.of') === 'k1');
  p = page(); p.fail = { 'name=infusions': true }; await p.look();
  const none = p.run('accountInfusionLog.length');
  p.fail = {}; await p.look();
  check('and is read again soon after', none === 0 && p.run('accountInfusionLog.length') === 1, none);

  const good = results.filter(Boolean).length;
  console.log(good + '/' + results.length);
  process.exit(good === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
