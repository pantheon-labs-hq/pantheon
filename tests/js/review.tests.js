// Tests for the page Review (app/js/review.js): its words for what is known of a line, what waits, and that the page is listed
// only in a development build. On made-up lines.
'use strict';

(function (T) {
  if (typeof reviewTie !== 'function') return;
  const line = o => Object.assign({ id: 'a', speaker: '', words: '', meaning: '', answer: '', doubt: false, sure: 50, wait: 10, heard: 5, modes: [], missions: 1, tie: null }, o);

  T('review: what a line comes with is said in words: later, before, about the same time, and nothing without a tie', () => {
    const tie = (from, to) => reviewTie(line({ tie: { event: 'Made-up capsule landed', times: 4, from, to } }));
    return tie(29, 33) === '\u201cMade-up capsule landed\u201d 29 to 33 seconds later, 4 of 5 times' && tie(-6, -4) === '\u201cMade-up capsule landed\u201d 4 to 6 seconds before, 4 of 5 times'
      && tie(0, 1).includes('at the same time') && tie(-2, 3).includes('at about the same time') && tie(8, 8).includes(' 8 seconds later') && reviewTie(line({})) === '';
  });
  T('review: how sure and which title, in words: never a code', () => reviewSure(line({ sure: 58 })) === 'Not sure yet, 58%' && reviewSure(line({ sure: 90 })) === 'Quite sure, 90%'
    && reviewSure(line({ answer: 'fixed', sure: 100 })) === 'You checked this' && /differently/.test(reviewSure(line({ answer: 'right', doubt: true })))
    && !reviewTitle(line({ id: 'DMadeUp0010Ikki' })).includes('DMadeUp') && reviewWhere(line({ modes: ['MT_SURVIVAL', 'MT_NOTHING_KNOWN'], missions: 2 })) === 'Survival, in 2 missions');
  T('review: only what still waits is asked', () => reviewWaiting([line({}), line({ wait: 0, answer: 'right' })]).length === 1);
  T('review: the page is listed only in a development build', () => {
    const P = window.PantheonPages, has = () => P.all().some(p => p.id === 'review');
    return !has() && !!P.REVIEW.menu && !!P.REVIEW.does;
  });
})(window.PantheonTest);
