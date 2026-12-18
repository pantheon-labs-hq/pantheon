// Tests for Bragi's page (app/js/videos.js, plan 58) as fixed after bug hunt 3: drawn into a hidden box with the
// helper's answers stubbed (made-up data only), never playing anything: no player frame is made by these tests.
'use strict';

(function (T) {
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const CH1 = 'UCzzzzzzzzzzzzzzzzzzzz01';
  if (typeof window.TOKEN === 'undefined') window.TOKEN = 'made-up-token';
  // A made-up list as the helper sends it.
  const list = (over) => Object.assign({ now: Date.UTC(2026, 11, 18), keySet: false, checks: 'on', job: null, nextAt: null,
    channels: [{ id: CH1, title: 'Made-up Builds Channel', tags: ['builds'], starter: false, checkedAt: 0, okAt: 0, problem: '', backoffUntil: 0, count: 0 }],
    videos: [], mine: {}, ownTags: [], creatorsHidden: [], creatorsOwn: [], icons: {}, damaged: '' }, over || {});
  // Draws the page into a hidden box on its All videos tab; returns the box. The helper's answers come from `answer`.
  let answer = null;
  const stub = async () => { if (answer instanceof Error) throw answer; return JSON.parse(JSON.stringify(answer)); };
  // Runs one test with the helper's answers stubbed, putting back what was there.
  const withStub = fn => async () => {
    const had = window.api; window.api = stub;
    try { return await fn(); } finally { window.api = had; reset(); }
  };
  function mount() {
    if (typeof PantheonBlocks !== 'undefined' && PantheonBlocks.rememberTab) PantheonBlocks.rememberTab('videos', 'all');
    const box = document.getElementById('videosTestBox') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'videosTestBox', hidden: true }));
    box.replaceChildren(...renderVideos());
    return box;
  }
  function reset() { vids.data = null; vids.problem = ''; vids.message = ''; vids.loading = null; }

  T('Videos BH3-009: the list is read again on every visit, and a failed read can be tried again', withStub(async () => {
    reset();
    answer = list({ ownTags: ['first'] }); mount(); await vids.loading;
    eq(vids.data.ownTags, ['first']);
    answer = list({ ownTags: ['second'] }); mount(); await vids.loading;
    eq(vids.data.ownTags, ['second']);
    reset();
    answer = new Error('the helper is away'); const box = mount(); await vids.loading;
    const again = Array.from(box.querySelectorAll('#videosStatus button')).find(b => b.textContent === 'Try again');
    if (!again) throw new Error('no Try again');
    answer = list({ ownTags: ['third'] }); again.click(); await vids.loading;
    eq([vids.data.ownTags, vids.problem], [['third'], '']);
    return true;
  }));
})(window.PantheonTest);
