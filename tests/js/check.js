// The engine's output checks and malformed-input harness (resilience standard, section 2). Loaded by the engine test
// page after harness.js; any test file can use it.
//   PantheonCheck.bad(value)            the paths in a result that hold NaN or Infinity, or a text that reads
//                                       "undefined", "NaN", "[object Object]" (a number or name gone wrong): [] when none
//   PantheonCheck.inputs                the made-up bad inputs every total function must take without throwing
//   PantheonCheck.malformed(fn, opts)   calls fn with each bad input in each of opts.arity places (default 1), the
//                                       other places given opts.good (default: undefined); gives the problems: a throw,
//                                       or a bad() result. opts.allowThrow: names a function that may throw (rarely).
//   PantheonCheck.total(name, fn, opts) a test of its own: T('malformed input: <name>', ...)
'use strict';

(function (global) {
  const BIG = [];
  for (let i = 0; i < 20000; i++) BIG.push(i % 7 ? { id: '/Lotus/MadeUp/Thing' + i, n: i } : null);
  const deep = (() => { let o = { end: true }; for (let i = 0; i < 200; i++) o = { next: o, list: [o] }; return o; })();
  const inputs = [
    ['undefined', undefined], ['null', null], ['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['zero', 0], ['negative', -1],
    ['huge', 1e308], ['empty text', ''], ['text', 'not what it wants'], ['number text', '12abc'], ['true', true],
    ['empty list', []], ['list of nulls', [null, undefined, NaN]], ['empty object', {}], ['object of NaN', { a: NaN, b: undefined, c: null }],
    ['wrong-typed fields', { id: 42, name: {}, count: 'many', list: 'not a list', rank: -5, ts: 'yesterday' }],
    ['unknown game id', '/Lotus/MadeUp/NewInUpdate/Unknown'], ['a function', () => 0], ['deeply nested', deep], ['very large list', BIG]
  ];
  // NaN and Infinity anywhere in the result; texts that show a value gone wrong. Seen objects are walked once.
  function bad(value, path, seen, out) {
    path = path || 'result'; seen = seen || new Set(); out = out || [];
    if (out.length > 20) return out;
    if (typeof value === 'number') { if (!Number.isFinite(value)) out.push(path + ' = ' + value); return out; }
    if (typeof value === 'string') { if (/\bundefined\b|\bNaN\b|\[object Object\]/.test(value)) out.push(path + ' = "' + value.slice(0, 80) + '"'); return out; }
    if (!value || typeof value !== 'object' || seen.has(value)) return out;
    seen.add(value);
    if (value instanceof Map) { for (const [k, v] of value) bad(v, path + '.get(' + String(k).slice(0, 40) + ')', seen, out); return out; }
    if (value instanceof Set) { for (const v of value) bad(v, path + '{}', seen, out); return out; }
    if (Array.isArray(value)) { for (let i = 0; i < value.length && i < 50000; i++) bad(value[i], path + '[' + i + ']', seen, out); return out; }
    for (const k of Object.keys(value)) bad(value[k], path + '.' + k, seen, out);
    return out;
  }
  function malformed(fn, opts) {
    const o = opts || {}, arity = o.arity || 1, good = o.good || [], problems = [];
    for (let place = 0; place < arity; place++) {
      for (const [label, input] of inputs) {
        const args = [];
        for (let i = 0; i < arity; i++) args.push(i === place ? input : good[i]);
        let r;
        try { r = fn.apply(null, args); } catch (e) {
          if (!o.allowThrow) problems.push('argument ' + (place + 1) + ' ' + label + ': threw ' + String(e && e.message || e).slice(0, 120));
          continue;
        }
        if (r && typeof r.then === 'function') continue;   // a promise: its own tests look at what it settles with
        const b = bad(r);
        if (b.length) problems.push('argument ' + (place + 1) + ' ' + label + ': ' + b.slice(0, 3).join(', '));
      }
    }
    return problems;
  }
  // The problems are kept for the test report (window.PantheonCheckProblems), so a failing test says what it met.
  global.PantheonCheckProblems = global.PantheonCheckProblems || {};
  function total(name, fn, opts) {
    global.PantheonTest('malformed input: ' + name, () => {
      if (typeof fn !== 'function') { global.PantheonCheckProblems[name] = ['not a function']; return false; }
      const p = malformed(fn, opts);
      if (p.length) { global.PantheonCheckProblems[name] = p; throw new Error(p.length + ' problem(s): ' + p.slice(0, 4).join(' | ')); }
      return true;
    });
  }
  global.PantheonCheck = { inputs, bad: v => bad(v), malformed, total };
})(window);
