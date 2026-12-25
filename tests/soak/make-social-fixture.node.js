// Made-up social state for the Friends and Help soak (tests/soak/social-soak.js, tools/Start-SocialSoak.ps1): one
// player and 50 made-up friends made with the app's own code (tests/js/requests-flow.node.js runs app/js/presence.js,
// help.js, squads.js and groups.js for each), befriended, their scope keys shared, 10 groups planned between them, and
// each friend's presence, relics, wishlist, tradeables and (every fifth) a squad post published to the player.
// Written as one JSON file: the player's vault, me, contacts, groups and stored envelopes, and for each friend what the
// soak page needs to seal a fresh presence (their vault, the presence scope and slot). Names and keys are made up here,
// each run; nothing real is read. Never written into the repository: give a path outside it.
// Run: node tests/soak/make-social-fixture.node.js <out.json> [friends=50] [groups=10]
'use strict';
const fs = require('fs');
const H = require('../js/requests-flow.node.js');

const out = process.argv[2];
const N = Number(process.argv[3]) || 50, G = Number(process.argv[4]) || 10;
if (!out) { console.error('Give the file to write.'); process.exit(2); }

const ITEMS = ['Lavos Prime Neuroptics Blueprint', 'Nikana Prime Hilt', 'Forma Blueprint', 'Braton Prime Barrel', 'Rhino Prime Systems', 'Ash Prime Chassis', 'Soma Prime Stock', 'Volt Prime Helmet'];
const RELICS = ['Axi A1', 'Lith B2', 'Meso C3', 'Neo D4', 'Axi E5'];
const HUBS = ['Fortuna', 'Cetus', 'Necralisk', 'Zariman', 'Sanctum Anatomica'];
const liveAt = activity => async () => ({ setting: 'on', live: { found: true, writing: true, activity } });
const pick = (list, i) => list[i % list.length];

(async () => {
  const t0 = Date.now();
  const me = await H.makePeer('SoakPlayer');
  const friends = [];
  for (let i = 1; i <= N; i++) friends.push(await H.makePeer('Tenno' + String(i).padStart(2, '0')));
  for (const f of friends) await H.befriend(me, f);
  const all = { audience: 'all' };
  for (const f of friends) f.ctx.social.me.sharing = { scopes: { presence: all, relics: all, wishlist: all, tradeables: all, squads: all } };
  me.ctx.social.me.sharing = { scopes: { presence: all } };
  // Each friend's scopes made and their keys given to the player (a share), then read by the player.
  for (const f of friends) { await f.ctx.socialPrepareScopes(); await f.ctx.relayShare(); await f.check(); }
  await me.readFriends();
  // 10 groups: each owned by a friend, with the player and three other friends; edits go round until all agree.
  for (let g = 0; g < G; g++) {
    const owner = friends[(g * 5) % N], others = [1, 2, 3].map(k => friends[(g * 5 + k) % N]);
    const made = await owner.ctx.groupsCreate('plan', 'Friday plan ' + (g + 1), [H.idOf(me), ...others.map(H.idOf)]);
    await H.round(owner, me, ...others);
    await owner.ctx.groupsEdit(made.meta.id, d => owner.ctx.PantheonDocs.planSet(d, 'notes', 'Bring a Rhino ' + (g + 1)));
    await H.round(owner, me, ...others);
  }
  // Each friend's parts: presence (a hub), relics, wishlist, tradeables, and every fifth a squad post.
  for (let i = 0; i < N; i++) {
    const f = friends[i];
    f.relics = { tiles: [{ name: pick(RELICS, i), refinement: 'Radiant', count: 1 + (i % 3) }], needs: [pick(ITEMS, i + 1)] };
    f.wish = [{ item: pick(ITEMS, i + 2), n: 1 }, { item: pick(ITEMS, i + 3), n: 2 }];
    f.spares = [{ item: pick(ITEMS, i + 4), n: 1 + (i % 2) }];
    await f.ctx.presenceTick(liveAt({ kind: 'hub', name: pick(HUBS, i) }));
    for (const label of ['relics', 'wishlist', 'tradeables']) await f.ctx.helpPublish(label, true);
    if (i % 5 === 0) await f.ctx.squadsPost({ what: pick(RELICS, i) + ' radshare', relic: pick(RELICS, i), slots: 2, at: 0, note: 'radiant' });
    await f.check();
  }
  const S = me.ctx.PantheonSocialCrypto;
  const fixture = {
    made: Date.now(),
    note: 'Made-up players for the Friends and Help soak (tests/soak/make-social-fixture.node.js). Nothing here is real.',
    player: {
      vault: me.ctx.social.vault, me: me.ctx.social.me, contacts: me.ctx.social.contacts,
      store: me.store.map(m => ({ id: m.id, sender: m.sender, json: m.json })),
      local: Object.fromEntries(['pantheon.help.friends'].map(k => [k, me.ctx.localStorage.getItem(k)]).filter(e => e[1] !== null))
    },
    friends: []
  };
  for (const f of friends) {
    const cur = f.ctx.socialCurrent('presence');
    fixture.friends.push({
      name: f.name, id: H.idOf(f), folder: await me.ctx.socialSenderFolder(H.idOf(f)), fp: S.hex(await S.fingerprint(H.idOf(f))),
      vault: f.ctx.social.vault, presence: cur ? { sid: cur.sid, epoch: cur.ep.epoch, slot: await f.ctx.relaySlot(cur.sid) } : null
    });
  }
  fs.writeFileSync(out, JSON.stringify(fixture));
  const kinds = {};
  for (const m of fixture.player.store) kinds[m.json.cls] = (kinds[m.json.cls] || 0) + 1;
  console.log('made ' + N + ' friends, ' + (fixture.player.me.groups || []).length + ' groups, ' + fixture.player.store.length + ' stored envelopes ' + JSON.stringify(kinds) + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s');
  process.exit(0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
