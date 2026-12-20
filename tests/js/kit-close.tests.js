// Mitra's recovery kit window closed before Done (0.1.89; the owner lost a code that way on 2026-12-19): it asks
// first, Keep going is the default, the red No backup card stays, and a kit file already written is called out.
// A made-up identity only (kit-close-stubs.js): no crypto, no files, no real social folder.
'use strict';

(function (T) {
  const tick = () => new Promise(r => setTimeout(r, 0));
  const windows = () => [...document.querySelectorAll('dialog.social-window:not(.social-ask)')];
  const asking = () => document.querySelector('dialog.social-ask');
  const btn = (root, text) => [...root.querySelectorAll('button')].find(b => b.textContent === text);
  let queue = Promise.resolve();
  const inTurn = fn => () => { const run = queue.then(fn); queue = run.catch(() => null); return run; };
  const fresh = () => {
    for (const d of document.querySelectorAll('dialog.social-window')) d.remove();
    social.vault = { rec: { pkcs8: 'made-up' }, dl: { id: 'made-up-id' } };
    social.me = { card: { name: 'Madeup Tenno' } };
    social.kitLeftOver = [];
    kitStub.saved = []; kitStub.done = 0;
    window.current = 'test'; window.show = () => {};
  };

  T('Mitra kit (0.1.89): Close, Esc and a click outside each ask first; Keep going is the default and keeps the window and its code', inTurn(async () => {
    fresh();
    socialKitWindow(null);
    const w = windows()[0], code = w.querySelector('.social-code-big').textContent;
    const problems = [];
    // Close
    btn(w, 'Close').click(); await tick();
    let a = asking();
    if (!a || a.textContent.indexOf("Your recovery code isn't saved yet. If you close now, this code is lost and you'll get a new one next time. Close anyway?") < 0) problems.push('Close did not ask');
    if (a && document.activeElement !== btn(a, 'Keep going')) problems.push('Keep going is not the default');
    if (a) { btn(a, 'Keep going').click(); await tick(); }
    if (!w.isConnected || w.querySelector('.social-code-big').textContent !== code) problems.push('Keep going did not keep the window and its code');
    // Esc on the window, then Esc on the question (Keep going)
    w.dispatchEvent(new Event('cancel', { cancelable: true })); await tick();
    a = asking(); if (!a) problems.push('Esc did not ask');
    if (a) { a.dispatchEvent(new Event('cancel', { cancelable: true })); await tick(); }
    if (!w.isConnected || asking()) problems.push('Esc on the question did not mean Keep going');
    // A click outside the window
    w.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await tick();
    a = asking(); if (!a) problems.push('a click outside did not ask');
    if (a) { btn(a, 'Close anyway').click(); await tick(); }
    if (w.isConnected) problems.push('Close anyway did not close');
    if ((social.kitLeftOver || []).length) problems.push('no kit file was written, yet one is noted');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  }));

  T('Mitra kit (0.1.89): closed after the kit file was written, the No backup card stays, says to delete that file, and offers "Save my recovery kit"', inTurn(async () => {
    fresh();
    const before = socialNoBackupCard().textContent;
    socialKitWindow(null);
    const w = windows()[0];
    const wrote = w.querySelector('input[type=checkbox]'); wrote.checked = true; wrote.dispatchEvent(new Event('change'));
    await btn(w, 'Save the kit file').onclick();
    btn(w, 'Close').click(); await tick();
    btn(asking(), 'Close anyway').click(); await tick();
    const card = socialNoBackupCard(), text = card.textContent;
    const r = { closed: !w.isConnected, saved: kitStub.saved.length, pending: socialPending(), note: text.indexOf("A kit file from this try can't be opened without its code; delete it.") >= 0,
      where: /Downloads folder/.test(text) && text.indexOf('Madeup-Tenno.pantheon-identity') >= 0, button: !!btn(card, 'Save my recovery kit'), red: /No backup/.test(text),
      noNoteBefore: before.indexOf('delete it') < 0, done: kitStub.done };
    if (r.closed && r.saved === 1 && r.pending && r.note && r.where && r.button && r.red && r.noNoteBefore && r.done === 0) return true;
    throw new Error(JSON.stringify(r));
  }));

  T('Mitra kit (0.1.89): with the code typed back and Done pressed, the window closes without asking', inTurn(async () => {
    fresh();
    socialKitWindow(null);
    const w = windows()[0];
    const wrote = w.querySelector('input[type=checkbox]'); wrote.checked = true; wrote.dispatchEvent(new Event('change'));
    await btn(w, 'Save the kit file').onclick();
    const groups = kitStub.code.text.split('-'), last = w.querySelector('input[aria-label="The last group of your recovery code"]');
    last.value = groups[groups.length - 1]; last.dispatchEvent(new Event('input'));
    const done = btn(w, 'Done');
    if (done.disabled) throw new Error('Done stayed off with the right group typed');
    await done.onclick(); await tick();
    const r = { closed: !w.isConnected, asked: !!asking(), done: kitStub.done, left: (social.kitLeftOver || []).length };
    for (const d of document.querySelectorAll('dialog.social-window')) d.remove();
    if (r.closed && !r.asked && r.done === 1 && r.left === 0) return true;
    throw new Error(JSON.stringify(r));
  }));
})(window.PantheonTest);
