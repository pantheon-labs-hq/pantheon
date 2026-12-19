// Stability pass (2026-12-18): page timers that kept closed pages in memory. A 30-minute run through every page of a
// large made-up account, then every window closed, left 96,000 DOM nodes and 1,573 listeners held (1,233 and 132
// at load); a heap snapshot showed the picture retry timers and Kairos's minute tick holding them.
'use strict';

(function (T) {
  T('Stability pass: a picture\'s next try holds its stand-in only weakly, draws again while it is on a page, and does nothing once its page is gone', () => {
    const realTimeout = window.setTimeout, RealWeakRef = window.WeakRef;
    const timers = [], weak = [];
    window.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    window.WeakRef = class { constructor(t) { weak.push(t); this.t = t; } deref() { return this.t; } };
    try {
      const box = el('div', {});
      document.body.append(box);
      const img = pictureChain(['/made-up/one.png'], 's', 'A made-up thing', 'mod');
      box.append(img);
      img.dispatchEvent(new Event('error'));            // the only source failed: the stand-in takes its place
      const blank = box.firstChild;
      const first = blank && blank.classList.contains('pic-none') && timers.length === 1 && timers[0].ms === 60000 && weak.length === 1 && weak[0] === blank;
      timers[0].fn();                                   // still on the page: tried again
      const again = box.firstChild && box.firstChild.tagName === 'IMG' && box.firstChild.getAttribute('src') === '/made-up/one.png';
      box.firstChild.dispatchEvent(new Event('error'));
      const blank2 = box.firstChild;
      const second = timers.length === 2 && timers[1].ms === 240000 && weak[1] === blank2;
      box.remove();                                     // the page closed
      timers[1].fn();
      const left = !blank2.isConnected && box.firstChild === blank2;
      return first && again && second && left;
    } finally { window.setTimeout = realTimeout; window.WeakRef = RealWeakRef; }
  });

  T('Stability pass: Kairos\'s minute tick is made out of any drawing (its function holds none of the page) and only once', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../app/js/kairos.js', false); x.send();
    const src = x.responseText;
    const render = src.slice(src.indexOf('function renderKairos('));
    const realInterval = window.setInterval, made = [];
    const had = kairosTimer;
    window.setInterval = (fn, ms) => { made.push(ms); return 777; };
    try {
      kairosTimer = null;
      kairosStartTimer(); kairosStartTimer();
      return !/setInterval\(/.test(render) && /kairosStartTimer\(\)/.test(render) && made.length === 1 && made[0] === 60000 && kairosTimer === 777;
    } finally { window.setInterval = realInterval; kairosTimer = had; }
  });
})(window.PantheonTest);
