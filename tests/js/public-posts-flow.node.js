// Public posts (app/js/public-posts.js) over a made-up relay: that the choice is offered only when the relay says public
// posts are open, that friends only is where every post starts, what is sent, and that one's own can be deleted.
// Run: node tests/js/public-posts-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(__dirname, '..', '..'), results = [];
const check = (name, ok, detail) => { results.push(!!ok); if (!ok) console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + JSON.stringify(detail).slice(0, 400))); };
// Just enough of the page: el() keeps what it was given.
const el = (tag, props, ...kids) => ({ tag, props: props || {}, kids: kids.flat().filter(k => k !== null && k !== undefined), on: {}, isConnected: true, textContent: kids.filter(k => typeof k === 'string').join(''), addEventListener(n, f) { this.on[n] = f; } });
const all = (n, tag) => (typeof n === 'string' ? [] : [...(n.tag === tag ? [n] : []), ...n.kids.flatMap(k => all(k, tag))]);
const words = n => (typeof n === 'string' ? n : n.kids.map(words).join(' '));
const calls = [], relay = { session: true, info: { ok: true, publicPosts: false } };
let posts = [], refuse = null;
const ctx = vm.createContext({ console, crypto: globalThis.crypto, Date, JSON, Math, TextEncoder, TextDecoder, el, relay, relayOn: () => true, relayRedraw() {}, socialRedraw() { ctx.redraws = (ctx.redraws || 0) + 1; }, feedView: {}, gameConfirm: async () => true,
  requestsConductAgreed: () => ctx.agreed, requestsConductWindow: async () => false,
  relayError: r => r.body.message, socialErr: e => e.message, PantheonFormat: { when: () => 'today' },
  relayCall: async (method, p, body) => {
    calls.push([method, p, body]);
    if (refuse) return { ok: false, status: 403, body: { message: refuse } };
    if (method === 'GET') return { ok: true, status: 200, body: { posts, left: 4, max: 500 } };
    if (body.remove) { posts = posts.filter(x => x.id !== body.remove); return { ok: true, status: 200, body: { removed: 1 } }; }
    posts = [{ id: body.id, text: body.text, tag: body.tag, t: 1, exp: 2, hidden: true }].concat(posts); return { ok: true, status: 200, body: { id: body.id } };
  } });
ctx.window = ctx;
for (const f of ['engine/social-codes', 'engine/social-posts', 'public-posts']) vm.runInContext(fs.readFileSync(path.join(root, 'app/js', f + '.js'), 'utf8'), ctx, { filename: f });
const B = name => vm.runInContext(name, ctx);

(async () => {
  B('publicPosts').on = true;
  check('a relay without public posts: no choice, no list, nothing sent', B('publicPostsPick')() === null && B('publicPostsSection')() === null && !B('publicPostsOn')() && !calls.length);
  relay.info.publicPosts = true;
  check('a choice doesn\'t come back after the relay was away', !B('publicPostsOn')());
  const radios = all(B('publicPostsPick')(), 'input');
  check('friends only is where a post starts', radios.length === 2 && 'checked' in radios[0].props && !('checked' in radios[1].props) && !B('publicPostsOn')());
  check('the choice says who can read it', /Strangers and the relay can read it, with your name and friend code/.test(words(B('publicPostsPick')())));
  radios[1].on.change();
  check('chosen', B('publicPostsOn')() && ctx.redraws === 1);
  B('publicPosts').drawn.isConnected = false;
  check('it is gone once the Feed tab was left', !B('publicPostsOn')());
  all(B('publicPostsPick')(), 'input')[1].on.change();
  check('a card is refused, not left out silently', /text only/.test(await B('publicPostSend')('x', '', { kind: 'build' }).catch(e => e.message)) && !calls.length && B('publicPostsOn')());
  check('the rules come first', /Agree to the rules/.test(await B('publicPostSend')('x', '', null).catch(e => e.message)) && !calls.length); ctx.agreed = true;
  refuse = 'Public posts open for you 7 days after your first connection to the relay.';
  check('the relay\'s no is said, and the choice stays for another try', await B('publicPostSend')('x', '', null).catch(e => e.message) === refuse && B('publicPostsOn')());
  refuse = null; calls.length = 0;
  await B('publicPostSend')('  Two more for a Netracell?\u202e  ', 'mission', null);
  check('only the words and the tag are sent', calls.length === 1 && calls[0][1] === '/v1/public' && Object.keys(calls[0][2]).sort().join() === 'id,tag,text' && calls[0][2].text === 'Two more for a Netracell?' && calls[0][2].tag === 'mission', calls);
  check('the next post starts with friends only again', !B('publicPostsOn')());
  check('nothing to list before it was asked for', B('publicPostsSection')() === null);
  await new Promise(r => setTimeout(r, 5));
  const section = B('publicPostsSection')();
  check('my own are listed, with what became of them', /Two more for a Netracell/.test(words(section)) && /Hidden after reports/.test(words(section)), words(section));
  await all(section, 'button')[0].onclick();
  check('deleted', !posts.length && calls.at(-1)[2].remove && /deleted/.test(words(B('publicPostsSection')())));
  console.log(results.filter(Boolean).length + '/' + results.length);
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch(e => { console.log('FAIL', e); process.exit(1); });
