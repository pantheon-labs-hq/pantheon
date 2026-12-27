// Names shared by the whole page: every script of app/index.html runs in one scope, so a name given twice is taken by
// the script that loads last, without an error. That happened on 2026-12-25: the squad finder's engine called itself
// PantheonFinder, as the "Go to" box's search engine does, and the box stopped finding anything. The Loadout tab had
// two functions of one name in one file: picking an item for a slot opened the list of loadouts.
// Run: node tests/js/globals.node.js
'use strict';

const fs = require('fs'), path = require('path');
const app = path.join(__dirname, '..', '..', 'app');
// Same name in two files, on purpose or harmless: the two do the same.
const KNOWN = new Set(['postJson']);
const scripts = [...fs.readFileSync(path.join(app, 'index.html'), 'utf8').matchAll(/<script src="\/(js\/[^"]+)"/g)].map(m => m[1]).filter(f => !f.includes('/vendor/'));
const where = new Map();
for (const file of scripts) {
  const names = [];
  for (const line of fs.readFileSync(path.join(app, file), 'utf8').split(/\r?\n/)) {
    const m = /^(?:async )?function\*? (\w+)|^(?:const|let|var|class) (\w+)|^\s*(?:global|window)\.(Pantheon\w+) = /.exec(line);
    if (m) names.push(m[1] || m[2] || m[3]);
  }
  for (const n of names) where.set(n, (where.get(n) || []).concat(file));
}
const twice = [...where].filter(([n, files]) => files.length > 1 && !KNOWN.has(n));
for (const [n, files] of twice) console.log('not ok ' + n + ' is defined in ' + files.join(' and '));
if (scripts.length < 100) { console.log('not ok only ' + scripts.length + ' scripts were read from index.html'); process.exit(1); }
console.log(twice.length ? twice.length + ' names taken twice' : 'all passed: ' + where.size + ' names in ' + scripts.length + ' scripts, none taken twice');
process.exit(twice.length ? 1 : 0);
