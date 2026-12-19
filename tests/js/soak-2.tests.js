// Tests for the second soak pass (2026-12-19): what a long run of every page showed. Nothing here reads an account.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('soak 2: ' + name, fn);

  // el() set className = value for any value, so { class: null } wrote class="null" (the Spiral Forecast's ticks
  // and a riven's rank stars, each hundreds of times a draw).
  T('el() gives no class for a class of null or undefined, and keeps one that is given', () => {
    const a = el('i', { class: null }), b = el('i', { class: undefined }), c = el('i', { class: 'on' }), d = el('i', { class: '' });
    return !a.hasAttribute('class') && !b.hasAttribute('class') && c.className === 'on' && d.getAttribute('class') === ''
      && el('span', {}, el('i', { class: null })).outerHTML === '<span><i></i></span>';
  });
})(window.PantheonTest);
