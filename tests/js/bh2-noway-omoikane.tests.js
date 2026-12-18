// Tests for Omoikane's counsel (app/js/engine/omoikane.js) with a goal that has no known recipe or shop (the owner,
// 2026-12-18: "Offer marked, fill later"): the page tells it which through opts.noWay. Made-up recipes and account.
'use strict';

(function (T) {
  const O = window.PantheonOmoikane, G = window.PantheonGoals;
  const index = G.recipeIndex([{ uniqueName: '/Lotus/Test/GunBlueprint', resultType: '/Lotus/Test/Gun', buildPrice: 20000, buildTime: 86400, consumeOnUse: true, num: 1,
    ingredients: [{ ItemType: '/Lotus/Test/Ferrite', ItemCount: 800 }] }]);
  const acct = owned => ({ summary: { credits: 1000, mr: 30 }, resources: [], blueprints: [], arsenal: owned ? [{ type: '/Lotus/Test/Lex' }] : [] });
  const goal = item => ({ id: 'g' + item.toLowerCase() + 'aaaa', item: '/Lotus/Test/' + item, count: 1 });
  const noWay = id => id === '/Lotus/Test/Lex';
  const name = id => String(id).split('/').pop();

  T('omoikane (no known way): a goal with no known recipe or shop is ranked last, lists nothing missing or to buy, and is named once in the advice', () => {
    const c = O.counsel([goal('Lex'), goal('Gun')], index, acct(false), { name, noWay, offers: () => [{ shop: 'Made Up Shop', cost: 1, currency: 'credits' }] });
    const lex = c.rows.find(r => r.goal.item === '/Lotus/Test/Lex'), gun = c.rows.find(r => r.goal.item === '/Lotus/Test/Gun');
    const said = c.advice.filter(a => a.kind === 'unknown');
    return lex.stage === 'unknown' && lex.stageText === 'No known recipe or shop yet' && lex.rank === 2 && gun.rank === 1 && lex.missingKinds === 0 && lex.missing.length === 0 && lex.buy.length === 0 &&
      lex.credits === 0 && said.length === 1 && /^1 goal with no known recipe or shop: Lex/.test(said[0].title) && !c.advice.some(a => a.kind === 'closest' && a.goal && a.goal.item === '/Lotus/Test/Lex') &&
      O.STAGES[O.STAGES.length - 1] === 'unknown';
  });

  T('omoikane (no known way): without opts.noWay the engine is as before; owning the thing makes the goal "have"', () => {
    const before = O.counsel([goal('Lex')], index, acct(false), { name }).rows[0], owned = O.counsel([goal('Lex')], index, acct(true), { name, noWay }).rows[0];
    return before.stage === 'gather' && before.missingKinds === 1 && owned.stage === 'have';
  });
})(window.PantheonTest);
