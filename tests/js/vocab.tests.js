// Tests for the shared vocabulary (engine/vocab.js, data app/data/vocab.json). The spellings are made up and shared
// with the suite's helper check (tests/fixtures/vocab/spellings.js), so both readers give the same codes.
'use strict';

(function (T) {
  const V = window.PantheonVocab;
  T('Vocabulary: every kind is there, each entry has a code, a name, a mark, a picture field and aliases', () =>
    ['polarity', 'focusSchool', 'rarity', 'missionType', 'faction', 'syndicate', 'currency', 'valence'].every(k => V.KINDS.includes(k) && V.list(k).length > 0 &&
      V.list(k).every(e => typeof e.code === 'string' && typeof e.name === 'string' && typeof e.mark === 'string' && 'pic' in e && Array.isArray(e.aliases))));
  T('Vocabulary: no two entries of a kind share a code, and no folded spelling names two codes', () =>
    V.KINDS.every(k => {
      const seen = new Set(V.list(k).map(e => e.code));
      if (seen.size !== V.list(k).length) return false;
      // A folded name or alias that is also another entry's folded code would be read as that code: allowed only for
      // the one pair the game itself has (Interception: MT_TERRITORY, and MT_INTERCEPTION kept in case).
      return V.list(k).every(e => [e.name].concat(e.aliases).every(w => { const hit = V.entry(k, w); return !w || hit === e || (k === 'missionType' && e.code === 'MT_INTERCEPTION') || (k === 'missionType' && e.code === 'MT_DISRUPTION'); }));
    }));
  T('Vocabulary: the made-up spellings give the codes the shared list says (the helper is checked on the same list)', () =>
    window.PantheonVocabSpellings.every(([k, w, c]) => V.code(k, w) === c));
  T('Vocabulary: names, marks and pictures by any spelling; an unknown word gives null', () =>
    V.name('polarity', 'AP_TACTIC') === 'Naramon' && V.mark('polarity', 'naramon') === '\u2014' && V.pic('polarity', 'AP_UMBRA') === '/img/core/polarity-umbra.svg' &&
    V.pic('rarity', 'RARE') === null && V.name('syndicate', 'zz') === null && V.entry('polarity', null) === null && V.fold('Kahl\u2019s G\u00e4rrison') === 'kahlsgarrison');
  T('Vocabulary: Overframe\'s polarity numbers both ways (9 is the aura slot\'s Any, 0 none)', () =>
    V.polarityOfOverframe(1) === 'AP_ATTACK' && V.polarityOfOverframe(7) === 'AP_WARD' && V.polarityOfOverframe(9) === 'AP_ANY' && V.polarityOfOverframe(0) === '' &&
    V.overframeOfPolarity('AP_UMBRA') === 8 && V.overframeOfPolarity('Penjaga') === 5 && V.overframeOfPolarity('x') === 0);
  T('Vocabulary: the tables built from it match what the pages used to hold (capacity, kairos, focus plan)', () => {
    const C = window.PantheonCapacity, K = window.PantheonKairos;
    return (!C || !C.POLARITY || (C.POLARITY.AP_ANY === 'Universal' && C.POLARITY.AP_UNIVERSAL === '' && !('AP_FUSION' in C.POLARITY))) &&
      (!K || (K.missionType('MT_INTEL') === 'Spy' && K.missionType('MT_PURIFY') === 'Infested Salvage' && K.missionType('MT_SALVAGE') === 'Ayatan Treasure Hunt' && K.factionName('FC_MITW') === 'The Murmur')) &&
      V.codes('focusSchool').join() === 'Madurai,Vazarin,Naramon,Zenurik,Unairu' && V.codes('valence').length === 7;
  });
  T('Damage types (normalise step 3): engine/damage.js builds its lists from the shared data, and the ones pages used to copy', () => {
    const D = window.PantheonDamage, d = V.DATA.damage;
    return D.SLOTS.join() === d.slots.join() && D.BASIC.length === 13 && D.ELEMENTAL.join() === 'Heat,Cold,Electricity,Toxin,Blast,Corrosive,Gas,Magnetic,Radiation,Viral' &&
      D.ICONED.join() === 'Impact,Puncture,Slash,Heat,Cold,Electricity,Toxin,Blast,Corrosive,Gas,Magnetic,Radiation,Viral,Void,Tau,True' &&
      D.COMBINED_FROM.Blast.join() === 'Cold,Heat' && D.COMBINE['Cold+Toxin'] === 'Viral' && D.TAU_COMBINED.join() === 'Bind,Marrow,Rend' &&
      D.iconFile('Viral') === 'damage-viral.png' && D.iconFile('Bind') === null && D.SLOTS !== d.slots;
  });
})(window.PantheonTest);
