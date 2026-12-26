// Two LocalDecks that trust each other: linking with one code, switching over
// without signing in again, and what ends it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server/http.js';
import { DEFAULTS, merge } from '../src/config.js';
import { Links, Tickets, TICKET_MS, cleanUrl, hashKey, nameFor, newKey, peerOf } from '../src/link.js';
import { pollPeer } from '../src/peers.js';
import { redactConfig, keepSecrets } from '../src/backups.js';

const quiet = { warn() {}, error() {}, log() {} };
async function box(name, { token = `LOGIN-${name}` } = {}) {
  const config = merge(DEFAULTS, { auth: { token, readToken: `READ-${name}` }, peers: [] }); const log = [];
  const hub = { on() {}, audit: (e) => log.push(e), services: [], config, peers: {}, state: { host: name, statuses: {}, tailscale: { serve: [] } } };
  hub.pollPeers = async () => { hub.peers = Object.fromEntries(await Promise.all(config.peers.map(async (p) => [p.name, await pollPeer(p)]))); };
  hub.links = new Links({ config, name: () => name, save: (peers) => { config.peers = peers; }, poll: () => hub.pollPeers(), audit: hub.audit, wait: 4000 });
  const server = createServer({ hub, config, logger: quiet }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, headers = { authorization: `Bearer ${token}` }) => { const r = await fetch(url + p, { method, redirect: 'manual', headers: { 'content-type': 'application/json', 'x-localdeck': '1', ...headers }, body: body ? JSON.stringify(body) : undefined }); const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* a page */ } return { s: r.status, j, text, h: r.headers, cookie: r.headers.get('set-cookie') }; };
  return { name, config, hub, log, url, call, close: () => { server.closeAllConnections(); server.close(); } };
}

test('linking: addresses and names', () => {
  assert.equal(cleanUrl('pc.tail.ts.net'), 'https://pc.tail.ts.net:8800'); assert.equal(cleanUrl(' https://pc.tail.ts.net:8800/#ai '), 'https://pc.tail.ts.net:8800'); assert.equal(cleanUrl('192.0.2.5'), 'http://192.0.2.5:8800'); assert.equal(cleanUrl('nas:9000'), 'http://nas:9000');
  for (const bad of ['', null, 'javascript:alert(1)', 'file:///c:/x', 'https://user:pw@pc', 'http://']) assert.equal(cleanUrl(bad), null, String(bad));
  assert.equal(nameFor('Desk', 'https://a.ts.net', []), 'Desk'); assert.equal(nameFor('PC', 'https://pc-home.x.ts.net:8800', ['pc']), 'pc-home', 'two computers with the same name'); assert.equal(nameFor('<b>x', 'http://a', []), 'bx');
});

test('tickets: one use, one minute', () => {
  let now = 0; const t = new Tickets({ now: () => now }); const a = t.make('pc'); assert.equal(t.take(a), 'pc'); assert.equal(t.take(a), null); const b = t.make('pc'); now += TICKET_MS; assert.equal(t.take(b), null); assert.equal(t.take(undefined), null);
});

test('linking: one code sets up both, and each can switch to the other', async () => {
  const a = await box('desk'); const b = await box('laptop');
  try {
    // nothing without a code or a login
    const key = newKey(); const ask = (body, headers = {}) => b.call('POST', '/api/peers/accept', { name: 'x', url: a.url, key, ...body }, headers);
    assert.equal((await ask({})).j.code, 'link_need_code'); assert.equal((await ask({ code: 'AAAA-AAAA' })).j.code, 'pair_wrong'); assert.equal((await ask({}, { authorization: 'Bearer READ-laptop' })).j.code, 'link_need_code'); assert.equal((await ask({}, { authorization: 'Bearer LOGIN-laptop', 'x-localdeck': '' })).s, 403);
    assert.equal((await b.call('POST', '/api/peers/ticket', {}, {})).s, 401); assert.equal((await b.call('POST', '/api/peers/ticket', {}, { authorization: 'Bearer READ-laptop' })).s, 401); assert.deepEqual(b.config.peers, []);
    const code = (await b.call('POST', '/api/pair', {})).j.code;
    const r = await a.hub.links.link({ url: b.url, code, mine: a.url, actor: 'ui' }); assert.deepEqual(r, { ok: true, name: 'laptop', back: true });
    // each keeps its own way in and only a hash of what the other one uses
    const [pa] = a.config.peers; const [pb] = b.config.peers; assert.equal(pb.name, 'desk'); assert.equal(pb.url, a.url); assert.equal(pa.linkKey, hashKey(pb.token)); assert.equal(pb.linkKey, hashKey(pa.token)); assert.notEqual(pa.token, pb.token);
    assert.ok(!JSON.stringify([a.config.peers, b.config.peers]).includes('LOGIN')); for (let i = 0; i < 100 && !b.hub.peers.desk; i++) await new Promise((x) => setTimeout(x, 50)); assert.equal(b.hub.peers.desk?.ok, true, 'the other side looks on its own, a moment later'); assert.ok(a.log.some((e) => e.action === 'link')); assert.ok(b.log.some((e) => e.action === 'link' && e.what === 'desk'));
    // the key opens the status and a ticket, and nothing else
    const K = { authorization: `Bearer ${pa.token}` }; assert.equal((await b.call('GET', '/api/widget', null, K)).s, 200); for (const p of ['/api/state', '/api/config', '/api/settings', '/api/peers']) assert.equal((await b.call('GET', p, null, K)).s, 401, p);
    // a ticket signs in once
    const { ticket } = (await b.call('POST', '/api/peers/ticket', {}, K)).j; assert.equal((await b.call('POST', '/api/pair/claim', { key: ticket }, {})).s, 200); assert.equal((await b.call('POST', '/api/pair/claim', { key: ticket }, {})).s, 401, 'once');
    // a code made on one signs in on the other as well, once, and only between linked computers
    const typed = (box, code) => box.call('POST', '/api/pair/claim', { code }, {}); const theirs = (await b.call('POST', '/api/pair', {})).j.code; const got = await typed(a, theirs); assert.equal(got.s, 200); assert.ok(a.log.some((e) => e.message?.startsWith('pairing code made on laptop'))); assert.ok(b.log.some((e) => e.message === 'pairing code used to sign in at desk')); assert.equal((await typed(a, theirs)).j.code, 'pair_wrong', 'once'); assert.equal((await typed(b, theirs)).s, 401);
    const next = (await b.call('POST', '/api/pair', {})).j; for (const h of [{}, { authorization: 'Bearer ldp_not-a-key-of-anyone-here' }, { authorization: 'Bearer READ-laptop' }]) assert.equal((await b.call('POST', '/api/peers/code', { code: next.code }, h)).s, 401);
    const lk = a.config.peers[0].linkKey; a.config.peers[0].linkKey = undefined; assert.equal((await typed(a, next.code)).s, 401, 'a computer that may not work on this one cannot let anybody in'); a.config.peers[0].linkKey = lk; assert.equal((await b.call('GET', `/api/pair/${next.id}`)).j.state, 'waiting'); assert.equal((await typed(a, next.code)).s, 200);
    // each shows the other one whole, at its own address
    for (const [from, to, name] of [[a, b, 'laptop'], [b, a, 'desk']]) {
      assert.deepEqual((await from.call('POST', '/api/peers/go', { name, page: 'services' })).j, { ok: true, url: `/at/${name}/#services` });
      const page = await from.call('GET', `/at/${name}/`); assert.equal(page.s, 200); assert.match(page.text, /<script type="module" src="app\.js">/); assert.match(page.h.get('content-security-policy'), /script-src 'self'/); assert.match((await from.call('GET', `/at/${name}/base.js`)).h.get('content-type'), /javascript/);
      const packed = await fetch(`${from.url}/at/${name}/app.js`, { headers: { authorization: `Bearer LOGIN-${from.name}` } }); assert.equal(packed.headers.get('content-encoding'), 'gzip', 'files stay packed on the way through'); assert.match(await packed.text(), /function route/); assert.equal((await from.call('GET', `/at/${name}/app.js`, null, { authorization: `Bearer LOGIN-${from.name}`, 'if-none-match': packed.headers.get('etag') })).s, 304);
      const here = await from.call('GET', `/at/${name}/api/peers/here`); assert.equal(here.j.name, to.name); assert.equal(here.cookie, null, 'its session stays on the server'); assert.equal((await from.call('GET', '/api/peers/here')).j.name, from.name);
      assert.equal((await from.call('POST', `/at/${name}/api/pair`, {})).j.code.length, 9, 'it can be worked on'); assert.equal((await from.call('POST', `/at/${name}/api/pair`, {}, { authorization: `Bearer LOGIN-${from.name}`, 'x-localdeck': '' })).s, 403);
    }
    // only for who is signed in here, only for linked computers, one step deep
    assert.equal((await a.call('GET', '/at/laptop/api/state', null, {})).s, 401); assert.equal((await a.call('GET', '/at/laptop/', null, { authorization: 'Bearer READ-desk' })).h.get('location'), '/'); assert.equal((await a.call('GET', '/at/laptop')).h.get('location'), '/at/laptop/');
    assert.equal((await a.call('GET', '/at/nope/')).h.get('location'), '/?away=link_gone'); assert.equal((await a.call('GET', '/at/laptop/at/desk/api/state')).h.get('location'), '/?away=link_gone'); assert.equal((await a.call('GET', '/at/%E0%A4%A/')).h.get('location'), '/?away=link_gone');
    assert.equal((await a.call('POST', '/api/peers/go', { name: 'laptop', page: '"><script>' })).j.url, '/at/laptop/'); assert.equal((await a.call('POST', '/api/peers/go', { name: 'nope' })).j.code, 'link_gone'); assert.equal((await a.call('POST', '/api/peers/go', { name: 'laptop' }, {})).s, 401); a.config.peers.push({ name: 'ro', url: b.url, token: 'READ-laptop' }); assert.equal((await a.call('POST', '/api/peers/go', { name: 'ro' })).j.code, 'link_first'); assert.equal((await a.call('GET', '/at/ro/')).h.get('location'), '/?away=link_gone'); a.config.peers.pop();
    // live updates come through as they happen
    const es = await fetch(`${a.url}/at/laptop/api/events`, { headers: { authorization: 'Bearer LOGIN-desk' } }); assert.match(es.headers.get('content-type'), /event-stream/); const rd = es.body.getReader(); assert.match(new TextDecoder().decode((await rd.read()).value), /"host":"laptop"/); await rd.cancel();
    // its login changed: signs in again by itself. Removed over there, or off: said so
    b.config.auth.token = 'NEW-LOGIN'; assert.equal((await a.call('GET', '/at/laptop/api/peers/here')).j.name, 'laptop'); const keep = b.config.peers; b.config.peers = []; b.config.auth.token = 'NEWER'; assert.deepEqual((await a.call('GET', '/at/laptop/api/peers/here')).j.code, 'peer_ended'); b.config.peers = keep; assert.equal((await a.call('GET', '/at/laptop/api/peers/here')).s, 200);
    b.config.auth.token = 'NEWEST'; const seen = b.log.length; assert.ok((await Promise.all(Array.from({ length: 6 }, () => a.call('GET', '/at/laptop/api/peers/here')))).every((r) => r.j.name === 'laptop')); assert.ok(b.log.slice(seen).filter((e) => e.message?.startsWith('switched over')).length <= 2, 'one sign-in for all of them');
    b.close(); await new Promise((r) => setTimeout(r, 100)); assert.equal((await a.call('GET', '/at/laptop/api/state')).j.code, 'peer_silent'); assert.equal((await a.call('POST', '/api/peers/go', { name: 'laptop' })).j.code, 'peer_silent'); assert.equal((await a.call('GET', '/at/laptop/')).h.get('location'), '/?away=peer_silent'); assert.equal((await a.call('POST', '/api/peers/remove', { name: 'nope' })).s, 404);
  } finally { a.close(); b.close(); }
});

test('linking: from an entry with a login token, again, and what goes wrong', async () => {
  const a = await box('desk'); const b = await box('laptop'); const go = (o) => a.hub.links.link({ mine: a.url, actor: 'ui', ...o });
  try {
    a.config.peers = [{ name: 'mine', url: `${b.url}/`, token: 'LOGIN-laptop', mac: '02:00:00:00:00:01' }];
    assert.deepEqual(await go({ name: 'mine' }), { ok: true, name: 'mine', back: true }); assert.equal(a.config.peers.length, 1); assert.equal(a.config.peers[0].mac, '02:00:00:00:00:01'); assert.ok(a.config.peers[0].token.startsWith('ldp_'), 'the login token is gone');
    const before = a.config.peers[0].token; const code = (await b.call('POST', '/api/pair', {})).j.code; assert.equal((await go({ url: b.url, code })).ok, true); assert.equal(a.config.peers.length, 1); assert.equal(b.config.peers.length, 1, 'again replaces, it does not add'); assert.equal(peerOf({ headers: { authorization: `Bearer ${before}` } }, b.config), null, 'the old key is dead');
    // removed over there: refused here
    b.config.peers = []; assert.equal((await pollPeer(a.config.peers[0])).code, 'rejected'); assert.equal((await a.call('POST', '/api/peers/go', { name: 'mine' })).j.code, 'peer_ended');
    a.config.peers = [{ name: 'ro', url: b.url, token: 'READ-laptop' }]; assert.equal((await go({ name: 'ro' })).code, 'link_need_code');
    a.config.peers = []; assert.equal((await go({ url: b.url })).code, 'link_need_code'); assert.equal((await go({ url: b.url, code: 'AAAA-AAAA' })).code, 'pair_wrong'); assert.equal((await go({ url: 'ftp://x', code: 'x' })).code, 'link_bad_url'); assert.equal((await go({ url: b.url, code: 'x', mine: null })).code, 'link_no_url');
    assert.equal((await go({ url: a.url, code: 'x' })).code, 'link_self'); const own = (await a.call('POST', '/api/pair', {})).j.code; assert.equal((await go({ url: a.url, code: own, mine: 'https://desk.example:8800' })).code, 'link_self', 'its own address under another name');
    const old = new Links({ config: { peers: [] }, save() {}, name: () => 'x', fetchImpl: async () => Response.json({ error: 'login required' }, { status: 401 }) }); assert.equal((await old.link({ url: 'nas', code: 'x', mine: a.url })).code, 'link_old');
    const off = new Links({ config: { peers: [{ name: 'n', url: 'http://nas:8800', token: 't' }] }, save() {}, name: () => 'x', fetchImpl: async () => { throw new TypeError('fetch failed'); } }); assert.equal((await off.link({ url: 'nas', code: 'x', mine: a.url })).code, 'link_silent');
    // refusals never look like "signed out" to the page
    assert.equal((await a.call('POST', '/api/peers/link', { url: b.url, code: 'x' })).s, 409); assert.equal((await a.call('POST', '/api/peers/link', { url: b.url, code: 'x' }, {})).s, 401);
  } finally { a.close(); b.close(); }
});

test('linking: exports carry no key, and an import keeps this one\'s own', () => {
  const cur = { peers: [{ name: 'n', url: 'https://n', token: 'ldp_SECRET', linkKey: 'sha256:HASH' }] }; const out = redactConfig(cur); assert.deepEqual(out.peers, [{ name: 'n', url: 'https://n' }]); assert.equal(keepSecrets(out, cur).peers[0].linkKey, 'sha256:HASH');
});
