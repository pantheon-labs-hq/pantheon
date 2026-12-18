// Pantheon: the two scripts run inside an Overframe build page (2026-12-18). helper/Pantheon.Overframe.psm1 reads this
// file and runs it in the browser it opened on the page the player named, followed by
// "PantheonOverframeReady(document)" (is the page there yet?) or "PantheonOverframeRead(document)" (what it holds).
// The engine tests (tests/js/overframe.tests.js) run the same functions on made-up pages.
//
// Reads:  the page's title, its own data (the __NEXT_DATA__ script Overframe's pages carry) and the names shown in its
//         build slots. Takes the build's number, title, code ("buildstring", as in Overframe's "?bs=" links), the
//         item's number, name, game id and categories, the Archon shards and the slot names. Never the author, guide,
//         comments, votes or anything about the player.
// Sends:  nothing. Clicks nothing, changes nothing on the page.
// The parsing contract (what fromPage in app/js/engine/overframe.js expects): { v: 1, page, problem, build, slots }.
'use strict';

window.PantheonOverframeReady = function (doc) {
  // 'check' while Cloudflare (or Overframe) checks the browser; 'ready' when the page's data is in; 'other' for a page
  // without it; 'wait' while loading.
  var t = doc.title || '';
  if (/just a moment|attention required|checking your browser|verify you are human|security check/i.test(t) ||
      doc.querySelector('#challenge-running, #challenge-form, #challenge-stage, .cf-turnstile, #cf-wrapper')) return 'check';
  if (doc.getElementById('__NEXT_DATA__')) return doc.readyState === 'loading' ? 'wait' : 'ready';
  return doc.readyState === 'complete' ? 'other' : 'wait';
};

window.PantheonOverframeRead = function (doc) {
  var out = { v: 1, page: '', problem: '' };
  var t = doc.title || '';
  var nd = doc.getElementById('__NEXT_DATA__');
  if (!nd) { out.problem = /not found/i.test(t) ? 'not found' : 'no page data'; return JSON.stringify(out); }
  var j = null;
  try { j = JSON.parse(nd.textContent); } catch (e) { out.problem = 'page data unreadable'; return JSON.stringify(out); }
  out.page = String((j && j.page) || '');
  var pp = (j && j.props && j.props.pageProps) || {}, d = pp.data || {}, it = pp.item || {};
  if (out.page === '/404') { out.problem = 'not found'; return JSON.stringify(out); }
  out.build = { id: d.id, name: d.title, buildstring: d.buildstring, slotType: d.slot_type || null, itemRank: d.item_rank, formas: d.formas,
    item: { id: it.id, name: it.name, path: it.path, categories: it.categories },
    shards: Array.isArray(d.shards) ? d.shards.map(function (s) { return [s.slot_id, s.shard_id, s.tauforged ? 1 : 0]; }) : [] };
  // The build's slots: each group of slots (mods, the arcanes, a Kitgun's or Zaw's parts) and the name in each slot.
  var root = doc.querySelector('[class*="BuildCalculator_buildSlots"]');
  out.slots = [];
  if (root) for (var g = 0; g < root.children.length; g++) {
    var grp = root.children[g], cls = String(grp.className || '');
    var kind = /arcaneSlots/.test(cls) ? 'arcanes' : /modSlots/.test(cls) ? 'mods' : 'other', names = [];
    for (var s = 0; s < grp.children.length; s++) { var n = grp.children[s].querySelector('[class*="Mod_name"]'); names.push(n ? n.textContent.trim() : ''); }
    out.slots.push({ kind: kind, names: names });
  }
  return JSON.stringify(out);
};
