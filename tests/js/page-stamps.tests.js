// Tests for the stamp on the pictures Boosters and the Mods screen name themselves (0.1.89, static stamps): every
// shipped picture address (/img/...) in app/js/boosters.js and app/js/game-mods.js is passed through pictureStamp, so
// with the build's stamp the browser keeps it a year and a reload asks for none again.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };
  for (const file of ['/js/boosters.js', '/js/game-mods.js']) {
    T('page stamps: every /img/ address ' + file.slice(4) + ' names itself goes through pictureStamp', () => {
      const src = read(file).replace(/^\s*\/\/.*$/gm, '').replace(/\/\/ .*$/gm, '');
      if (!src) return file + ' not found';
      const bare = src.split('\n').filter(l => /['(]\/img\//.test(l) && !/pictureStamp\('\/img\//.test(l));
      return bare.length ? 'not stamped: ' + bare.map(l => l.trim().slice(0, 100)).join(' | ') : true;
    });
  }
})(window.PantheonTest);
