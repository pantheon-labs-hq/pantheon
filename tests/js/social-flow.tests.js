// The whole of social step 1 in one page, with three made-up identities (Ana, Kai and Cass; keys made fresh each
// run, nothing real): Ana shares parts of a made-up account with Kai in a share file (sealed keys and scope
// envelopes); Kai reads exactly the parts given to him; Cass, who holds the same file, reads nothing; Ana takes Kai off
// the arsenal (it goes to Cass alone, under a new key), and her next file's arsenal is closed to him while the rest still opens; Ana restores from her kit and
// her friend code is the same. Uses the engine modules only (social-crypto, envelope, scopes, contacts, account-share).
'use strict';

(function (T) {
  const S = window.PantheonSocialCrypto, E = window.PantheonEnvelope, C = window.PantheonSocialCodes, Sc = window.PantheonScopes, Ct = window.PantheonContacts, A = window.PantheonAccountShare;
  const NOW = Date.now();
  const inventory = () => ({
    AccountId: { $oid: 'aaaaaaaaaaaaaaaaaaaaaaaa' }, PlayerLevel: 9,
    Suits: [{ ItemId: { $oid: 's1' }, ItemType: '/Made/Up/FrameA', XP: 900000 }],
    XPInfo: [{ ItemType: '/Made/Up/FrameA', XP: 900000 }],
    Upgrades: [{ ItemId: { $oid: 'u1' }, ItemType: '/Made/Up/ModA', UpgradeFingerprint: '{"lvl":5}' }],
    QuestKeys: [{ ItemType: '/Made/Up/QuestA', Completed: true }]
  });

  // One player as the page holds them: vault, keyring, card, contacts, sharing settings, scope ids.
  async function player(name) {
    const made = await S.makeIdentity({ name, now: NOW, label: name + ' PC' });
    return { name, vault: made.vault, card: made.card, ring: await S.keyring(made.vault), contacts: Ct.empty(), sharing: Sc.clean(null), ids: {}, given: {} };
  }
  // Ana's share file for her friends: per scope with readers, one scope envelope, and a sealed key per reader.
  async function bundle(p, inv, rotate) {
    const envs = [], box = p.ring.boxes[0];
    for (const l of Sc.labels().filter(x => x.pick)) {
      const readers = Sc.readersOf(p.sharing, p.contacts, l.label);
      if (!readers.length) continue;
      const sid = p.ids[l.label] || (p.ids[l.label] = C.b64u(crypto.getRandomValues(new Uint8Array(16))));
      const eps = p.vault.scopes[sid] || [];
      if (!eps.length || (rotate || []).includes(l.label)) p.vault.scopes[sid] = eps.concat([Object.assign(await S.newScopeEpoch(eps.length + 1, NOW), { label: l.label })]);
      p.ring = await S.keyring(p.vault);
      const ep = p.vault.scopes[sid][p.vault.scopes[sid].length - 1], rk = p.ring.scopes[sid].find(e => e.epoch === ep.epoch);
      const part = await S.packContent('acct.part', A.exportPart(inv, l.pick, p.name, NOW, 'v1'), { compress: true });
      envs.push(await S.scopeSeal({ padded: part.padded, z: part.z, from: p.card.id, scopeId: sid, epoch: ep.epoch, scopeKey: rk.key, sender: rk.sk, t: NOW }));
      for (const id of readers) {
        const to = Ct.find(p.contacts, id).card;
        const k = await S.packContent('scope.key', { scope: sid, label: l.label, epoch: ep.epoch, key: ep.key, skPub: ep.sk.pub, from: ep.made });
        envs.push(await S.seal({ padded: k.padded, z: k.z, from: p.card.id, myBox: box, toBox: to.box, t: NOW }));
      }
      p.given[l.label] = readers;
    }
    return E.bundleText(p.card, envs);
  }
  // A reader's Pantheon reading a share file: keys first, then parts. Returns the picks it could read.
  async function read(r, text) {
    const b = E.readBundle(text, NOW), cardOf = id => Ct.cardOf(r.contacts, id);
    if (!b.ok || !(await S.verifyCard(b.card)).ok) return null;
    const order = { seal: 0, open: 1, scope: 2 }, envs = b.envs.slice().sort((x, y) => order[x.cls] - order[y.cls]), parts = [];
    for (const env of envs) {
      if (env.cls === 'scope') r.ring = await S.keyring(r.vault);
      const o = await S.open(env, r.ring, cardOf, NOW);
      if (!o.ok) continue;
      if (o.kind === 'scope.key') {
        const held = r.vault.held[o.from] = r.vault.held[o.from] || {};
        held[o.data.scope] = (held[o.data.scope] || []).concat([{ epoch: o.data.epoch, key: o.data.key, skPub: o.data.skPub, label: o.data.label }]);
      } else if (o.kind === 'acct.part') parts.push(o.data);
    }
    const j = A.joinParts(parts);
    return j.ok ? j.file.picks.join() : '';
  }

  T('social flow: a sealed share file gives a friend exactly the parts chosen for him; another holder reads nothing; a part taken off is closed to him in the next file; a restore keeps the code', async () => {
    const ana = await player('Ana'), kai = await player('Kai'), cass = await player('Cass');
    ana.contacts = Ct.add(ana.contacts, kai.card, 'link', NOW).list;
    kai.contacts = Ct.add(kai.contacts, ana.card, 'link', NOW).list;
    cass.contacts = Ct.add(cass.contacts, ana.card, 'link', NOW).list;   // Cass knows Ana's card, but Ana did not add Cass
    // Ana: arsenal and mods to all friends, everything else to nobody.
    for (const l of Sc.labels()) ana.sharing.scopes[l.label] = { audience: 'nobody', chosen: [] };
    ana.sharing.scopes['acct.arsenal'] = { audience: 'all', chosen: [] };
    ana.sharing.scopes['acct.mods'] = { audience: 'all', chosen: [] };
    ana.sharing.scopes['acct.quests'] = { audience: 'nobody', chosen: [] };
    const first = await bundle(ana, inventory());
    const kaiFirst = await read(kai, first), cassFirst = await read(cass, first);
    // Ana adds Cass, and gives the arsenal to Cass alone: Kai is taken off it, so it gets a new key (epoch 2) that
    // only Cass is given. Kai still holds the old key, which does not open the new file's arsenal.
    ana.contacts = Ct.add(ana.contacts, cass.card, 'link', NOW).list;
    ana.sharing.scopes['acct.arsenal'] = { audience: 'chosen', chosen: [cass.card.id] };
    const plan = Sc.changes(ana.sharing, ana.contacts, ana.given);
    const second = await bundle(ana, inventory(), plan.filter(c => c.rotate).map(c => c.label));
    const kaiSecond = await read(kai, second), cassSecond = await read(cass, second);
    // Ana's kit, then a restore: the same identity, so the same friend code.
    const code = await S.fingerprint(ana.card.id).then(C.friendCode);
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    const kit = await S.makeKit(S.kitBody(ana.vault, ana.name, null), bytes, NOW, ana.card.id);
    const opened = await S.openKit(kit, bytes);
    const back = await S.restore(opened.body, { now: NOW + 1000, label: 'New PC' });
    const codeBack = await S.fingerprint(back.vault.dl.id).then(C.friendCode);
    const okCard = (await S.verifyCard(back.card)).ok;
    return kaiFirst === 'arsenal,mods' && cassFirst === '' && plan.some(c => c.label === 'acct.arsenal' && c.rotate && c.drop.includes(kai.card.id))
      && kaiSecond === 'mods' && cassSecond === 'arsenal,mods' && code === codeBack && okCard && back.vault.dl.seq > ana.vault.dl.seq || [kaiFirst, cassFirst, kaiSecond, cassSecond, code === codeBack, okCard].join(' / ');
  });
})(window.PantheonTest);
