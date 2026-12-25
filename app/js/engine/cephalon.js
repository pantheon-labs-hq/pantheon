// Pantheon engine: setting up the local AI (plan 26, "Cephalon"; session s50). Pure functions.
// The helper gives the facts (helper/Pantheon.Cephalon.psm1: is the local AI program installed, does it answer, which
// models it has, the PC's graphics memory, memory and free disk); this file turns them into the steps the Settings
// page shows, the model choices with which of them fit this PC, and plain words for what went wrong in a test.
'use strict';

(function (global) {
  // llama3.1:8b was measured too and is not offered (the owner, 2026-11-27): 28 of 34 right, and at 5.6 GB it went
  // over the edge of an 8 GB card three times with the game open (no answer, the game slowed down).
  // The models the guide offers, smallest first. sizeGb: the download (all three measured on the owner's PC,
  // 2026-11-27; the notes are from the trial of that day, docs/planning/26b-cephalon-trial.md). `note` is what Pantheon knows of it, said plainly.
  const OPTIONS = [
    { model: 'qwen2.5:3b', sizeGb: 1.9, words: 'Small', note: 'Fast and light, but not reliable. In Pantheon\'s trial it got 24 of 34 test questions right: it misread lists and looked in the wrong place. It takes about 2.3 GB of graphics memory.' },
    { model: 'qwen2.5:7b', sizeGb: 4.7, words: 'Medium', note: 'Pantheon\'s pick. In the trial it got 31 of 34 right, every question that needs one lookup, and said so when Pantheon had no data. It takes about 4.9 GB of graphics memory. Beside the running game on an 8 GB card it kept answering in under 2 seconds, with about half a GB to spare.' }
  ];
  // Judgement, said as such on the page: a model answers quickly when it fits the graphics card's memory with about
  // 1.5 GB to spare; else it runs on the processor, slowly, and needs about its own size plus 4 GB of memory.
  const GPU_SPARE = 1.5, RAM_SPARE = 4;
  function fits(sizeGb, pc) {
    const gpu = pc && pc.gpuGb > 0 ? Number(pc.gpuGb) : null, ram = pc && pc.ramGb > 0 ? Number(pc.ramGb) : null, disk = pc && pc.diskGb != null ? Number(pc.diskGb) : null;
    if (disk != null && disk < sizeGb + 2) return { fit: 'no', why: 'not enough free disk space (it needs about ' + Math.ceil(sizeGb + 2) + ' GB free)' };
    if (gpu != null && gpu >= sizeGb + GPU_SPARE) return { fit: 'good', why: 'fits your graphics card (' + gpu + ' GB)' };
    if (ram != null && ram >= sizeGb + RAM_SPARE) return { fit: 'slow', why: gpu != null ? 'too big for your graphics card (' + gpu + ' GB): it would run on the processor, slowly' : 'no graphics card memory was found: it would run on the processor, slowly' };
    if (gpu == null && ram == null) return { fit: 'unknown', why: 'Pantheon could not read this PC\'s memory' };
    return { fit: 'no', why: 'this PC has too little memory for it' };
  }
  // (2026-12-23) Ollama also lists cloud models, which it runs on its own servers: named <model>:cloud or
  // <model>-cloud, or marked so by the helper (cloud: true, from Ollama's remote_host / remote_model). Never offered,
  // and one chosen before is refused (the helper refuses it too, before anything is sent).
  const CLOUD = 'This model runs on Ollama\'s servers, not on your PC, so Pantheon doesn\'t use it.';
  const UNCHECKED = 'Pantheon could not check that this model runs on your PC, so it did not ask it. Press "Check again", then ask again.';
  const UNCHECKED_LIST = 'Ollama did not show a model file on this PC for these, so Pantheon doesn\'t use them.';
  const isCloud = (name, s) => /[:-]cloud$/i.test(String(name || '')) || ((s && s.models) || []).some(m => m && m.name === name && m.cloud);
  const chatModels = s => ((s && s.models) || []).filter(m => m && m.chat && m.name && !m.cloud && !isCloud(m.name));
  const cloudModels = s => ((s && s.models) || []).filter(m => m && m.name && (m.cloud || isCloud(m.name)));

  // status: the helper's answer ({ setting, installed, running, models, model, pc, test, available }).
  // Returns { state, steps: [{ id, done, title, text }], options: [{ model, sizeGb, words, note, fit, why, have,
  // command }], recommended (a model name or ''), chosen, ready }.
  //   state: 'off' | 'unavailable' | 'install' | 'start' | 'model' | 'choose' | 'test' | 'ready'.
  function advise(status) {
    const s = status || {};
    if (s.setting !== 'on') return { state: 'off', steps: [], options: [], recommended: '', chosen: '', ready: false };
    const have = chatModels(s), names = have.map(m => m.name);
    const options = OPTIONS.map(o => Object.assign({}, o, fits(o.sizeGb, s.pc), { have: names.indexOf(o.model) >= 0, command: 'ollama pull ' + o.model }));
    // Recommended: the largest offered model that fits the graphics card; else the largest that runs at all.
    const good = options.filter(o => o.fit === 'good'), slow = options.filter(o => o.fit === 'slow');
    const recommended = good.length ? good[good.length > 1 ? 1 : 0].model : slow.length ? slow[0].model : '';
    const chosen = names.indexOf(s.model) >= 0 ? s.model : '';
    const chosenCloud = !!s.model && isCloud(s.model, s);
    const tested = !!(s.test && !s.test.running && s.test.ok && s.test.model === chosen && chosen);
    const state = s.available === false ? 'unavailable' : !s.installed ? 'install' : !s.running ? 'start' : !have.length ? 'model' : !chosen ? 'choose' : !tested ? 'test' : 'ready';
    const order = ['install', 'start', 'model', 'choose', 'test', 'ready'], at = order.indexOf(state);
    const done = id => at > order.indexOf(id);
    const steps = state === 'unavailable' ? [] : [
      { id: 'install', done: done('install'), title: 'Install Ollama', text: done('install') ? 'Ollama is installed.'
        : 'Ollama is the free program that runs AI models on your own PC. Get the Windows installer from ollama.com (its own site) and run it. Pantheon does not download or install it for you. Then press "Check again".' },
      { id: 'start', done: done('start'), title: 'Start Ollama', text: done('start') ? 'Ollama is running' + (s.version ? ' (version ' + s.version + ').' : '.')
        : 'Ollama is installed but does not answer. Start it from the Start menu (search for "Ollama"); a llama icon appears by the clock when it runs. Then press "Check again".' },
      { id: 'model', done: done('model'), title: 'Get a model', text: done('model') ? 'Ollama has ' + have.length + PantheonFormat.word(have.length, ' model that can chat: ', ' models that can chat: ') + names.join(', ') + '.'
        : 'Ollama has no model that can chat yet. Pick one below, open a terminal (Start menu, "Terminal" or "PowerShell"), paste its line and press Enter. The download is several GB and runs inside Ollama, not Pantheon. Then press "Check again".' },
      { id: 'choose', done: done('choose'), title: 'Choose the model Pantheon uses', text: done('choose') ? 'Pantheon uses ' + chosen + '.' : chosenCloud ? s.model + ': ' + CLOUD + ' Pick one of the models you have in the list below.' : 'Pick one of the models you have in the list below.' },
      { id: 'test', done: done('test'), title: 'Ask a test question', text: done('test') ? 'The test question was answered in ' + s.test.seconds + ' seconds.'
        : 'Press "Ask a test question". The first answer can take a minute while the model loads; later ones are quick.' }
    ];
    return { state, steps, options, recommended, chosen, ready: state === 'ready', chosenCloud, cloud: cloudModels(s).map(m => m.name),
      unchecked: ((s && s.models) || []).filter(m => m && m.name && m.unchecked && !m.cloud && !isCloud(m.name)).map(m => m.name) };
  }

  // What a failed test means and what to do, in plain words. test: { ok, problem, seconds, model }.
  function trouble(test, status) {
    if (!test || test.running || test.ok) return '';
    const p = String(test.problem || ''), model = test.model || 'the model';
    if (p === 'cloud' || /HTTP 422/.test(p)) return CLOUD;
    if (p === 'unchecked' || /HTTP 424/.test(p)) return UNCHECKED;
    if (p === 'no answer') return 'Ollama did not answer. It may have been closed: start it from the Start menu, press "Check again", then ask again.';
    if (p === 'not found') return 'Ollama does not have ' + model + ' any more. Download it again (its line is under "Get a model"), or choose another model.';
    if (p === 'timeout') return model + ' took longer than three minutes. It is probably too big for this PC, or the game is using the graphics card. Close the game or choose a smaller model, then ask again.';
    if (p === 'empty') return model + ' answered with nothing. Ask again; if it keeps happening, choose another model.';
    if (/^status 5/.test(p)) return 'Ollama reported a fault while loading ' + model + '. The usual cause is too little free memory: close the game or other large programs, or choose a smaller model, then ask again.';
    const pc = status && status.pc;
    return 'The test did not work (' + (p || 'no reason given') + ').' + (pc && pc.gpuGb ? ' If the game is running it shares your graphics card\'s ' + pc.gpuGb + ' GB with the model.' : '') + ' Press "Check again", then ask again.';
  }

  const api = { OPTIONS, CLOUD, UNCHECKED, UNCHECKED_LIST, isCloud, fits, advise, trouble };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonCephalon = api;
})(typeof window !== 'undefined' ? window : globalThis);
