// Tiny test harness for the engine pages: T(name, fn) where fn returns true to pass.
'use strict';
window.PantheonTestResults = [];
window.PantheonTest = function (name, fn) {
  let ok = false, error = null;
  try { ok = fn() === true; } catch (e) { error = String(e && e.message || e); }
  window.PantheonTestResults.push({ name, ok, error });
};
// A test file that fails while it loads (a syntax error, a missing engine) would run none of its tests without a
// word: it is counted as a failure of its own.
window.addEventListener('error', e => { window.PantheonTestResults.push({ name: 'load error in ' + String(e.filename || '').replace(/^.*\/tests\/js\//, ''), ok: false, error: String(e.message || '') }); });
