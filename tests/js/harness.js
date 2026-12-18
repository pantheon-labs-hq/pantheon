// Tiny test harness for the engine pages: T(name, fn) where fn returns true to pass.
'use strict';
window.PantheonTestResults = [];
window.PantheonTestPending = [];
// A test may return a promise that settles with the page's own scripts (no timers, no network): the browser runs
// what is waiting after each script, so it is decided before report.js writes the results. One still waiting by then
// fails as "not finished".
window.PantheonTest = function (name, fn) {
  const entry = { name, ok: false, error: null };
  window.PantheonTestResults.push(entry);
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      entry.error = 'not finished';
      // (Social step 1) WebCrypto answers come back as tasks, after report.js has run: report.js writes the results
      // again once every waiting test has settled. A test that settles with anything but true says what it got.
      window.PantheonTestPending.push(r.then(v => { entry.ok = v === true; entry.error = v === true ? null : 'got ' + String(v).slice(0, 200); }, e => { entry.error = String(e && e.message || e); }));
    } else entry.ok = r === true;
  } catch (e) { entry.error = String(e && e.message || e); }
};
// A test file that fails while it loads (a syntax error, a missing engine) would run none of its tests without a
// word: it is counted as a failure of its own.
window.addEventListener('error', e => { window.PantheonTestResults.push({ name: 'load error in ' + String(e.filename || '').replace(/^.*\/tests\/js\//, ''), ok: false, error: String(e.message || '') }); });
