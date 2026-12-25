// Tests for the local AI's set-up guide (app/js/engine/cephalon.js), over made-up PCs.
'use strict';

(function (T) {
  const C = window.PantheonCephalon;
  const pc8 = { gpu: 'A card', gpuGb: 8, ramGb: 32, diskGb: 500 };
  const chat = name => ({ name, sizeGb: 2, parameters: '3B', chat: true });
  const on = more => Object.assign({ setting: 'on', installed: true, running: true, version: '0.1', models: [], model: '', pc: pc8, test: null, available: true }, more);

  T('local AI: switched off there is nothing to show; switched on, the guide stands at the first step not done: install, start, get a model, choose, test, ready', () => {
    const states = [C.advise({ setting: 'off' }), C.advise(on({ installed: false, running: false })), C.advise(on({ running: false })), C.advise(on({ models: [{ name: 'nomic-embed-text:latest', chat: false }] })),
      C.advise(on({ models: [chat('qwen2.5:3b')] })), C.advise(on({ models: [chat('qwen2.5:3b')], model: 'qwen2.5:3b' })),
      C.advise(on({ models: [chat('qwen2.5:3b')], model: 'qwen2.5:3b', test: { running: false, ok: true, seconds: 1.2, model: 'qwen2.5:3b' } }))].map(a => a.state);
    const ready = C.advise(on({ models: [chat('qwen2.5:3b')], model: 'qwen2.5:3b', test: { running: false, ok: true, seconds: 1.2, model: 'qwen2.5:3b' } }));
    const start = C.advise(on({ running: false }));
    return states.join() === 'off,install,start,model,choose,test,ready' && C.advise({ setting: 'off' }).steps.length === 0
      && ready.ready && ready.steps.every(s => s.done) && /1\.2 seconds/.test(ready.steps[4].text) && ready.chosen === 'qwen2.5:3b'
      && start.steps[0].done && !start.steps[1].done && /Start menu/.test(start.steps[1].text) && !start.steps[2].done;
  });
  T('local AI: a chosen model that Ollama no longer has is not chosen; a test of another model does not count; a helper told to leave the local AI alone says it is unavailable', () => {
    const gone = C.advise(on({ models: [chat('qwen2.5:7b')], model: 'qwen2.5:3b' }));
    const other = C.advise(on({ models: [chat('qwen2.5:7b'), chat('qwen2.5:3b')], model: 'qwen2.5:7b', test: { running: false, ok: true, seconds: 1, model: 'qwen2.5:3b' } }));
    return gone.state === 'choose' && gone.chosen === '' && other.state === 'test' && C.advise(on({ available: false })).state === 'unavailable';
  });
  T('local AI: which model fits: on an 8 GB card with 32 GB of memory both fit and the medium one is recommended; on a 4 GB card the small one fits and the medium one would be slow; with 8 GB of memory and no card the small one is slow and the medium one does not run; a full disk refuses all', () => {
    const big = C.advise(on({})), small = C.advise(on({ pc: { gpuGb: 4, ramGb: 16, diskGb: 100 } })), weak = C.advise(on({ pc: { gpuGb: null, ramGb: 8, diskGb: 100 } })), full = C.advise(on({ pc: { gpuGb: 8, ramGb: 32, diskGb: 3 } }));
    const fit = a => a.options.map(o => o.fit).join();
    return fit(big) === 'good,good' && big.recommended === 'qwen2.5:7b' && big.options[1].command === 'ollama pull qwen2.5:7b' && /8 GB/.test(big.options[0].why)
      && fit(small) === 'good,slow' && small.recommended === 'qwen2.5:3b' && fit(weak) === 'slow,no' && weak.recommended === 'qwen2.5:3b' && /processor/.test(weak.options[0].why)
      && fit(full) === 'no,no' && full.recommended === '' && /disk/.test(full.options[0].why)
      && C.advise(on({ models: [chat('qwen2.5:3b')] })).options[0].have === true && C.fits(2, null).fit === 'unknown';
  });
  T('local AI: a test that failed is explained: Ollama closed, the model gone, too slow, an empty answer, a fault while loading; a test that worked or still runs says nothing', () => {
    const t = p => C.trouble({ ok: false, problem: p, model: 'qwen2.5:7b' }, on({}));
    return /did not answer/.test(t('no answer')) && /does not have qwen2\.5:7b/.test(t('not found')) && /longer than three minutes/.test(t('timeout')) && /answered with nothing/.test(t('empty'))
      && /too little free memory/.test(t('status 500')) && /8 GB/.test(t('something else')) && C.trouble({ ok: true }, on({})) === '' && C.trouble({ running: true }, on({})) === '' && C.trouble(null) === '';
  });
  T('local AI (2026-12-23): Ollama\'s cloud models are never offered: one named :cloud or -cloud, or marked cloud by the helper, is left out of the models to choose; one chosen before is not chosen and is named with the plain sentence; a refusal (cloud, or not checked) reads the same', () => {
    const models = [chat('qwen2.5:7b'), chat('made-up:120b-cloud'), Object.assign(chat('made-up:cloud'), { chat: false, cloud: true }), Object.assign(chat('quiet:7b'), { chat: false, cloud: true })];
    const saved = C.advise(on({ models, model: 'quiet:7b' })), byName = C.advise(on({ models, model: 'made-up:120b-cloud' })), fine = C.advise(on({ models, model: 'qwen2.5:7b' }));
    const step = a => a.steps.filter(s => s.id === 'choose')[0].text;
    return saved.state === 'choose' && saved.chosen === '' && saved.chosenCloud === true && step(saved).indexOf('quiet:7b: ' + C.CLOUD) === 0
      && byName.chosen === '' && byName.chosenCloud === true && fine.chosen === 'qwen2.5:7b' && fine.chosenCloud === false
      && saved.cloud.join() === 'made-up:120b-cloud,made-up:cloud,quiet:7b' && saved.unchecked.length === 0
      && C.advise(on({ models: [chat('qwen2.5:7b'), Object.assign(chat('stub:1b'), { chat: false, unchecked: true })] })).unchecked.join() === 'stub:1b'
      && C.CLOUD === 'This model runs on Ollama\'s servers, not on your PC, so Pantheon doesn\'t use it.'
      && C.trouble({ ok: false, problem: 'cloud', model: 'quiet:7b' }, null) === C.CLOUD && C.trouble({ ok: false, problem: 'HTTP 422' }, null) === C.CLOUD
      && C.trouble({ ok: false, problem: 'HTTP 424' }, null) === C.UNCHECKED && C.isCloud('a:CLOUD') && !C.isCloud('cloudy:7b') && !C.isCloud('qwen2.5:7b');
  });
})(window.PantheonTest);