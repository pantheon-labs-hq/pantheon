// Writes the results into the page and its title.
'use strict';
// Tests still waiting (WebCrypto, social step 1) are written again once they settle; the suite runs the page with a
// virtual time budget, so the headless browser keeps the page until then.
(function () {
  const r = window.PantheonTestResults;
  const write = () => {
    const failed = r.filter(x => !x.ok);
    document.getElementById('out').textContent = r.map(x => (x.ok ? 'ok   ' : 'FAIL ') + x.name + (x.error ? '  (' + x.error + ')' : '')).join('\n');
    document.title = failed.length ? 'FAIL ' + failed.length + ' of ' + r.length : 'PASS ' + r.length;
  };
  write();
  const pending = window.PantheonTestPending || [];
  if (pending.length) Promise.allSettled(pending).then(write);
})();
