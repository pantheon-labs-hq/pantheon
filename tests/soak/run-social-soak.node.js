// The Friends and Help soak (2026-12-20, asked through the lead session: "a 2-hour soak of the Friends and Help tabs
// with made-up traffic (50 friends, 10 groups, presence churn): heap, nodes, timers and helper requests per hour, with
// no growth. Headless, nothing on screen, at Idle, and paused if Warframe runs.")
// Makes the made-up state (make-social-fixture.node.js), writes a copy of app/index.html that loads social-soak.js
// first (the helper's stand-in and the churn), and opens it in a headless Edge or Chrome at Idle priority (this process
// takes Idle first, and the browser it starts inherits it). Over the DevTools protocol it keeps the page "in use" (focus
// emulated, a pointer move each minute), switches between the Friends and Help tabs every 5 minutes, and every
// sample: collects garbage, then reads the page's heap, nodes and listeners and what social-soak.js counted (requests by
// route, live timers, errors). While Warframe runs the page is frozen (no timers, no churn) and the time is added on.
// Writes samples.jsonl and report.txt in its folder. Developer tool; reads only the repository, writes only -out.
// Run: node tests/soak/run-social-soak.node.js --out <folder outside the repo> [--minutes 120] [--sample 10] [--churn 60]
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const { spawn, execFile, execFileSync } = require('child_process');

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const root = path.resolve(__dirname, '..', '..');
const OUT = arg('out'), MINUTES = Number(arg('minutes', 120)), SAMPLE_MIN = Number(arg('sample', 10)), CHURN_S = Number(arg('churn', 60));
const TAB_MS = 5 * 60000, INPUT_MS = 60000, GAME_MS = 30000;
if (!OUT) { console.error('Give --out <folder outside the repository>.'); process.exit(2); }
if (path.resolve(OUT).toLowerCase().startsWith(root.toLowerCase())) { console.error('The soak writes outside the repository.'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const fileUrl = p => 'file:///' + path.resolve(p).replace(/\\/g, '/');
const log = line => { const l = new Date().toISOString().slice(11, 19) + ' ' + line; console.log(l); fs.appendFileSync(path.join(OUT, 'log.txt'), l + '\n'); };
const wait = ms => new Promise(r => setTimeout(r, ms));

function gameRunning() {
  return new Promise(done => execFile('tasklist', ['/FI', 'IMAGENAME eq Warframe.x64.exe', '/NH'], { windowsHide: true }, (e, out) => done(!e && /Warframe\.x64\.exe/i.test(String(out)))));
}
function getJson(url) {
  return new Promise((done, fail) => http.get(url, r => { let s = ''; r.on('data', d => { s += d; }); r.on('end', () => { try { done(JSON.parse(s)); } catch (e) { fail(e); } }); }).on('error', fail));
}
function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl), pending = new Map();
  let n = 0;
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.fail(new Error(m.error.message)); else p.done(m.result); } };
  const opened = new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });
  const send = (method, params) => new Promise((done, fail) => { const id = ++n; pending.set(id, { done, fail }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  return { opened, send, close: () => { try { ws.close(); } catch (e) { } } };
}

(async () => {
  try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch (e) { log('could not take Idle priority: ' + e.message); }
  const browser = ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(p => fs.existsSync(p));
  if (!browser) { log('no Edge or Chrome on this PC'); process.exit(2); }
  while (await gameRunning()) { log('Warframe is running: the soak waits for it to close'); await wait(5 * 60000); }

  const fixture = path.join(OUT, 'fixture.json');
  log(String(execFileSync(process.execPath, [path.join(__dirname, 'make-social-fixture.node.js'), fixture], { windowsHide: true })).trim());
  let html = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8').replace('{{PANTHEON_TOKEN}}', 'soak').replace(/(src|href)="\/(?!\/)/g, '$1="');
  html = html.replace('<head>', '<head>\n  <base href="' + fileUrl(path.join(root, 'app')) + '/">\n  <script src="' + fileUrl(path.join(__dirname, 'social-soak.js')) + '"></script>');
  const page = path.join(OUT, 'soak.html');
  fs.writeFileSync(page, html);
  const profile = path.join(OUT, 'profile');
  fs.rmSync(profile, { recursive: true, force: true });
  const url = fileUrl(page) + '?fixture=' + encodeURIComponent(fileUrl(fixture)) + '&churnMs=' + (CHURN_S * 1000);
  const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', '--js-flags=--expose-gc',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--enable-precise-memory-info', '--window-size=1600,1000', url], { windowsHide: true, stdio: 'ignore' });
  let port = 0;
  for (let i = 0; i < 100 && !port; i++) { await wait(200); try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch (e) { } }
  if (!port) { log('the browser gave no DevTools port'); proc.kill(); process.exit(1); }
  let target = null;
  for (let i = 0; i < 50 && !target; i++) { await wait(200); try { target = (await getJson('http://127.0.0.1:' + port + '/json/list')).find(t => t.type === 'page' && /soak\.html/.test(t.url)); } catch (e) { } }
  if (!target) { log('no page to drive'); proc.kill(); process.exit(1); }
  const c = cdp(target.webSocketDebuggerUrl);
  await c.opened;
  const evaluate = async expr => { const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
  await c.send('Performance.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  // The social state is read when the Friends page first opens (as for a player): the page is opened, then waited for.
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) { await wait(1000); try { ready = await evaluate("!!window.__soak && typeof show === 'function'"); } catch (e) { } }
  ready = false;
  for (let i = 0; i < 120 && !ready; i++) { await wait(1000); try { await evaluate("window.__soak.openTab('Friends')"); ready = await evaluate("typeof social !== 'undefined' && social.state === 'ready'"); } catch (e) { } }
  if (!ready) { log('the page did not get ready: ' + JSON.stringify(await evaluate('window.__soak ? window.__soak.sample() : null').catch(e => e.message))); }
  log('page ready: ' + JSON.stringify(await evaluate('window.__soak.fixture')));
  await evaluate("window.__soak.openTab('Friends')");

  const samples = [];
  async function sample(label) {
    await c.send('HeapProfiler.collectGarbage');
    const m = {}; for (const x of (await c.send('Performance.getMetrics')).metrics) m[x.name] = x.value;
    const s = await evaluate('window.__soak.sample()');
    const row = { at: Date.now(), ranMin: Math.round(ran / 60000), label, heapMb: +(m.JSHeapUsedSize / 1048576).toFixed(2), nodes: m.Nodes, listeners: m.JSEventListeners, documents: m.Documents, ...s };
    samples.push(row); fs.appendFileSync(path.join(OUT, 'samples.jsonl'), JSON.stringify(row) + '\n');
    log(label + ': heap ' + row.heapMb + ' MB, nodes ' + row.nodes + ', listeners ' + row.listeners + ', timers ' + row.timeouts + '+' + row.intervals + ', requests ' + row.requestsAll + ', churned ' + row.churned + ', stored ' + row.stored + ', shown ' + row.friendsShown + ', errors ' + row.errors.length + ', tab ' + row.tab);
  }
  let ran = 0, last = Date.now(), paused = false, nextTab = TAB_MS, nextInput = INPUT_MS, nextGame = 0, nextSample = 2 * 60000, tab = 'Friends', pausedMs = 0;
  const totalMs = MINUTES * 60000;
  while (ran < totalMs) {
    await wait(5000);
    const now = Date.now(), step = now - last; last = now;
    if (now >= nextGame) {
      nextGame = now + GAME_MS;
      const game = await gameRunning();
      if (game && !paused) { await evaluate('window.__soak.pause(true)'); await c.send('Page.setWebLifecycleState', { state: 'frozen' }); paused = true; log('Warframe is running: the page is frozen'); }
      else if (!game && paused) { await c.send('Page.setWebLifecycleState', { state: 'active' }); await evaluate('window.__soak.pause(false)'); paused = false; log('Warframe closed: the page runs again'); }
    }
    if (paused) { pausedMs += step; continue; }
    ran += step;
    if (ran >= nextInput) { nextInput = ran + INPUT_MS; await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200 + Math.floor(Math.random() * 800), y: 200 + Math.floor(Math.random() * 500) }); }
    if (ran >= nextTab) { nextTab = ran + TAB_MS; tab = tab === 'Friends' ? 'Help' : 'Friends'; await evaluate("window.__soak.openTab('" + tab + "')"); }
    if (ran >= nextSample) { nextSample = ran + SAMPLE_MIN * 60000; await sample('minute ' + Math.round(ran / 60000)); }
  }
  await sample('end');
  try { await c.send('Browser.close'); } catch (e) { }
  c.close(); await wait(2000); try { proc.kill(); } catch (e) { }

  // ---- the report: per hour, and growth from the first hour (after its first 10 minutes) to the last ----
  const lines = ['Friends and Help soak: ' + MINUTES + ' minutes run (' + Math.round(pausedMs / 60000) + ' paused while Warframe ran), a sample every ' + SAMPLE_MIN + ' minutes, presence churn every ' + CHURN_S + ' s.', ''];
  const hourOf = s => Math.floor(s.ranMin / 60);
  const hours = [...new Set(samples.map(hourOf))].sort((a, b) => a - b);
  let prev = samples[0];
  for (const h of hours) {
    const rows = samples.filter(s => hourOf(s) === h), endRow = rows[rows.length - 1];
    const req = {}; for (const k of Object.keys(endRow.requests)) { const d = endRow.requests[k] - ((prev.requests || {})[k] || 0); if (d) req[k] = d; }
    const mins = Math.max(1, endRow.ranMin - prev.ranMin);
    lines.push('Hour ' + (h + 1) + ' (minute ' + rows[0].ranMin + ' to ' + endRow.ranMin + '): heap ' + Math.min(...rows.map(r => r.heapMb)) + '-' + Math.max(...rows.map(r => r.heapMb)) + ' MB, nodes ' + Math.min(...rows.map(r => r.nodes)) + '-' + Math.max(...rows.map(r => r.nodes))
      + ', listeners ' + Math.min(...rows.map(r => r.listeners)) + '-' + Math.max(...rows.map(r => r.listeners)) + ', live timers ' + Math.min(...rows.map(r => r.timeouts + r.intervals)) + '-' + Math.max(...rows.map(r => r.timeouts + r.intervals))
      + ', helper requests ' + Math.round((endRow.requestsAll - prev.requestsAll) * 60 / mins) + ' an hour');
    lines.push('  by route (this hour): ' + Object.entries(req).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(', '));
    prev = endRow;
  }
  const first = samples.filter(s => s.ranMin >= 10 && s.ranMin <= 60), lastHour = samples.filter(s => s.ranMin > totalMs / 60000 - 60);
  const avg = (rows, k) => rows.length ? rows.reduce((a, r) => a + r[k], 0) / rows.length : NaN;
  const grow = k => { const a = avg(first, k), b = avg(lastHour, k); return { first: +a.toFixed(2), last: +b.toFixed(2), pct: +(((b - a) / a) * 100).toFixed(1) }; };
  const g = { heapMb: grow('heapMb'), nodes: grow('nodes'), listeners: grow('listeners') };
  const timersFirst = avg(first, 'timeouts') + avg(first, 'intervals'), timersLast = avg(lastHour, 'timeouts') + avg(lastHour, 'intervals');
  lines.push('', 'Growth, first hour (from minute 10) to the last hour (averages): heap ' + g.heapMb.first + ' -> ' + g.heapMb.last + ' MB (' + g.heapMb.pct + '%), nodes ' + g.nodes.first + ' -> ' + g.nodes.last + ' (' + g.nodes.pct + '%), listeners '
    + g.listeners.first + ' -> ' + g.listeners.last + ' (' + g.listeners.pct + '%), live timers ' + timersFirst.toFixed(1) + ' -> ' + timersLast.toFixed(1) + '.');
  const end = samples[samples.length - 1];
  lines.push('Presence churned ' + end.churned + ' times; ' + end.errors.length + ' page errors' + (end.errors.length ? ': ' + end.errors.slice(0, 5).join(' | ') : '') + '.');
  fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n');
  console.log('\n' + lines.join('\n'));
  process.exit(0);
})().catch(e => { log('soak stopped: ' + (e && e.stack || e)); process.exit(1); });
