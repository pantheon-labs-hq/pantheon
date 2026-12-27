// Tests for Janus's Timeline tab's words (app/js/janus-timeline.js; data convergence step 5): an entry's summary as
// the helper gives it, a thing it names put in the page's words, and nothing raw shown.
'use strict';

(function (T) {
  if (typeof timelineSummary !== 'function') return;
  T('janus timeline: an entry\'s words as given; a purchase, an invigoration and a booster named by what they name; a summary with a game path, "undefined", "NaN" or an object is never shown', () => {
    const was = typeof window.catalogueById !== 'undefined' ? window.catalogueById : undefined;
    window.catalogueById = new Map([['/Lotus/Made/Up/Thing', { name: 'Made Up Thing' }], ['/Lotus/Powersuits/Made/Up', { name: 'Made Up Frame' }]]);
    try {
      const a = timelineSummary({ summary: 'Mission won: Made Up Node (Venus)', refs: { node: 'SolNode1' } });
      const b = timelineSummary({ summary: 'Bought an item x2 for 35 platinum', refs: { item: '/Lotus/StoreItems/Made/Up/Thing' } });
      const c = timelineSummary({ summary: 'A Warframe was invigorated', refs: { frame: '/Lotus/Powersuits/Made/Up' } });
      const d = timelineSummary({ summary: 'A booster for 3 hours', refs: { booster: '/Lotus/Not/Known' } });
      const bad = ['Bought /Lotus/Types/X', 'undefined standing', 'NaN affinity', '[object Object]'].map(s => timelineSummary({ summary: s }));
      return a === 'Mission won: Made Up Node (Venus)' && b === 'Bought Made Up Thing x2 for 35 platinum' && c === 'Made Up Frame was invigorated' &&
        d === 'A booster for 3 hours' && bad.every(x => x === 'Something changed') && timelineSummary({}) === '' && timelineSummary({ summary: 'Trade done', refs: 'junk' }) === 'Trade done';
    } finally { window.catalogueById = was; }
  });
  T('janus timeline: of the checks against one reading of DE\'s profile only the last made is shown; another reading\'s check and every other kind stay', () => {
    const list = [{ at: 9, kind: 'de-check', n: 1 }, { at: 9, kind: 'de-check', n: 2 }, { at: 9, kind: 'de-stats', n: 3 }, { at: 9, kind: 'de-check', n: 4 }, { at: 9, kind: 'ee-mission', n: 5 }, { at: 5, kind: 'de-check', n: 6 }, { at: 5, kind: 'ee-mission', n: 7 }];
    return timelineShown(list).map(e => e.n).join() === '3,4,5,6,7' && timelineShown([]).length === 0;
  });
})(window.PantheonTest);
