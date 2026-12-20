// Tests for relic matching with friends (app/js/engine/social-relics.js, social step 3, piece 9): four made-up players'
// relics and needs give the expected radshares, inline lines and matches; a vaulted relic is marked; a friend's part out
// of shape is cleaned. The relic rewards are a made-up table, not the catalogue. The flow between made-up players over a
// made-up relay is in requests-flow.node.js.
'use strict';

(function (T) {
  const R = window.PantheonHelpRelics, E = window.PantheonEnvelope;
  const TABLE = {
    'axi a1': ['Akstiletto Prime Barrel', 'Forma Blueprint', 'Lavos Prime Neuroptics Blueprint'],
    'lith b2': ['Braton Prime Stock', 'Forma Blueprint', 'Nikana Prime Hilt'],
    'meso c3': ['Ash Prime Systems Blueprint', 'Forma Blueprint']
  };
  const rewardsOf = name => TABLE[R.keyOf(name)] || [];
  const tile = (name, refinement, count) => ({ name, refinement, count });
  const person = (id, name, tiles, needs) => ({ id, name, data: R.clean(R.mine(tiles, needs, 5)) });
  const me = person('me', 'Nia', [tile('Axi A1', 'Radiant', 2), tile('Axi A1', 'Intact', 5), tile('Lith B2', 'Intact', 1)], ['Ash Prime Systems Blueprint']);
  const ana = person('a', 'Ana', [tile('Axi A1', 'Intact', 3), tile('Meso C3', 'Flawless', 1)], ['Lavos Prime Neuroptics Blueprint', 'Nikana Prime Hilt']);
  const kai = person('k', 'Kai', [tile('Axi A1', 'Exceptional', 1), tile('Lith B2', 'Intact', 2)], []);
  const oto = person('o', 'Oto', [tile('Axi A1 Relic', 'Intact', 1)], ['Braton Prime Stock']);
  const friends = [ana, kai, oto];

  T('help relics: my part lists relics by refinement and needs once each; a friend\'s part out of shape is cleaned', () => {
    const m = R.mine([tile('Axi A1', 'Radiant', 2), tile('Axi A1', 'Intact', 0), tile('', 'Intact', 1), tile('Neo Z9', 'Weird', 1)], ['X', 'X', ''], 9);
    const c = R.clean({ owned: [{ relic: 'Axi A1', ref: 'radiant', n: 2 }, { relic: 'Neo N1', ref: 'gold', n: 1 }, { relic: 'Lith\u0000 L1', ref: 'intact', n: -1 }, 'x'], needs: ['A', 7, ''], updated: 'x', extra: 1 });
    return m.owned.length === 1 && m.owned[0].ref === 'radiant' && m.owned[0].n === 2 && m.needs.join() === 'X' && m.updated === 9
      && c.owned.length === 1 && c.needs.join() === 'A' && c.updated === 0 && !('extra' in c) && R.clean(null) === null && R.clean('x') === null;
  });

  T('help relics: the line under a relic names who has it and who needs a part from it; names are matched without "Relic"', () => {
    const l = R.line('Axi A1', friends, rewardsOf), none = R.line('Neo Z9', friends, rewardsOf), one = R.line('Meso C3', [ana], rewardsOf);
    const two = R.line('Lith B2', [ana, kai], rewardsOf);
    return l.holders.length === 3 && l.text.startsWith('3 friends have this relic') && /Ana needs Lavos Prime Neuroptics Blueprint from it/.test(l.text)
      && none.text === '' && one.text === 'Ana has this relic' && two.text === 'Kai has this relic · Ana needs Nikana Prime Hilt from it'
      && R.holders('axi a1 relic', [oto])[0].n === 1;
  });

  T('help relics: radshares are relics I and 3 friends hold, most needed first, with each one\'s refinements; vaulted marked', () => {
    const s = R.radshares(me, friends, rewardsOf, name => R.keyOf(name) === 'axi a1');
    const fewer = R.radshares(me, [ana, kai], rewardsOf);
    return s.length === 1 && s[0].relic === 'Axi A1' && s[0].holders.length === 4 && s[0].holders[0].who === 'me'
      && R.refsText(s[0].holders[0].refs) === 'Radiant x2, Intact x5' && s[0].needed === 1 && s[0].needers[0].name === 'Ana' && s[0].vaulted === true
      && fewer.length === 0;
  });

  T('help relics: my relics a friend needs and theirs I need; /invite lines skip names with spaces and repeats', () => {
    const give = R.forFriend(me, ana, rewardsOf), get = R.forMe(me, ana, rewardsOf), toOto = R.forFriend(me, oto, rewardsOf);
    return give.length === 2 && give[0].parts.length === 1 && give.map(x => x.relic).sort().join() === 'Axi A1,Lith B2'
      && get.length === 1 && get[0].relic === 'Meso C3' && get[0].parts.join() === 'Ash Prime Systems Blueprint'
      && toOto.length === 1 && toOto[0].relic === 'Lith B2' && R.forFriend(me, kai, rewardsOf).length === 0
      && R.inviteLines(['Ana', 'Ana', 'Two Words', '', 'Kai']).join('|') === '/invite Ana|/invite Kai';
  });

  T('help relics: the "relics" content kind keeps its fields and refuses a bad shape', () => {
    const ok = E.readContent(E.contentBytes('relics', Object.assign({ extra: 1 }, R.mine([tile('Axi A1', 'Intact', 1)], ['A'], 5))));
    const bad = E.readContent(E.contentBytes('relics', { owned: 'x', needs: [], updated: 1 }));
    return ok.ok && ok.known && ok.data.owned.length === 1 && !('extra' in ok.data) && !bad.ok;
  });
})(window.PantheonTest);
