// Malformed-input tests (resilience standard, section 2) for the shared forms of the normalise plan: each public
// function takes every made-up bad input of PantheonCheck.inputs without throwing and gives no NaN or Infinity.
// Other modules add their own lines here (or in their own test file) with PantheonCheck.total.
'use strict';

(function () {
  const C = window.PantheonCheck, F = window.PantheonFormat, V = window.PantheonVocab, Ti = window.PantheonTime, B = window.PantheonBuildSchema, D = window.PantheonDamage;
  for (const k of ['num', 'pct', 'pctOf', 'span', 'ago', 'when', 's']) C.total('PantheonFormat.' + k, F[k], { arity: 2 });
  C.total('PantheonFormat.left', F.left, { arity: 3, good: [Date.now() + 60000, Date.now(), null] });
  C.total('PantheonFormat.plural', F.plural, { arity: 3, good: [2, 'mod', 'mods'] });
  C.total('PantheonFormat.word', F.word, { arity: 3, good: [2, 'mod', 'mods'] });
  for (const k of ['fold', 'list', 'codes']) C.total('PantheonVocab.' + k, V[k], { arity: 1 });
  for (const k of ['entry', 'code', 'name', 'mark', 'pic']) C.total('PantheonVocab.' + k, V[k], { arity: 2, good: ['polarity', 'AP_ATTACK'] });
  C.total('PantheonVocab.map', V.map, { arity: 2, good: ['polarity', 'name'] });
  C.total('PantheonVocab.polarityOfOverframe', V.polarityOfOverframe);
  C.total('PantheonVocab.overframeOfPolarity', V.overframeOfPolarity);
  for (const k of ['localDay', 'localDayStart', 'localDayOf', 'nextLocalDay', 'localIsoWeek', 'utcDay', 'utcDayStart', 'nextUtcDay', 'weekStart', 'nextWeekStart', 'fromSeconds']) C.total('PantheonTime.' + k, Ti[k]);
  C.total('PantheonBuildSchema.clean', B.clean, { arity: 2, good: [{ weapon: '/Lotus/Weapons/MadeUp', mods: [] }, 'weapon'] });
  for (const k of ['ref', 'polarity', 'valence', 'isPath']) C.total('PantheonBuildSchema.' + k, B[k]);
  if (D && D.iconFile) C.total('PantheonDamage.iconFile', D.iconFile);
})();
