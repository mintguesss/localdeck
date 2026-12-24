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
  const call = async (method, p, body, headers = { authorization: `Bearer ${token}` }) => { const r = await fetch(url + p, { method, headers: { 'content-type': 'application/json', 'x-localdeck': '1', ...headers }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json(), cookie: r.headers.get('set-cookie') }; };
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
    assert.ok(!JSON.stringify([a.config.peers, b.config.peers]).includes('LOGIN')); assert.equal(b.hub.peers.desk.ok, true); assert.ok(a.log.some((e) => e.action === 'link')); assert.ok(b.log.some((e) => e.action === 'link' && e.what === 'desk'));
    // the key opens the status and a ticket, and nothing else
    const K = { authorization: `Bearer ${pa.token}` }; assert.equal((await b.call('GET', '/api/widget', null, K)).s, 200); for (const p of ['/api/state', '/api/config', '/api/settings', '/api/peers']) assert.equal((await b.call('GET', p, null, K)).s, 401, p);
    // switching over signs the browser in, once, on the same page
    for (const [from, to, name] of [[a, b, 'laptop'], [b, a, 'desk']]) {
      const go = (await from.call('POST', '/api/peers/go', { name, page: 'services' })).j; assert.equal(go.signedIn, true); const [, ticket, page] = go.url.match(/#pair=([\w-]+)\/(\w+)$/); assert.ok(go.url.startsWith(to.url)); assert.equal(page, 'services');
      const ok = await to.call('POST', '/api/pair/claim', { key: ticket }, {}); assert.equal(ok.s, 200); assert.equal((await to.call('GET', '/api/config', null, { cookie: ok.cookie.split(';')[0] })).s, 200); assert.equal((await to.call('POST', '/api/pair/claim', { key: ticket }, {})).s, 401, 'once');
    }
    assert.ok(!(await a.call('POST', '/api/peers/go', { name: 'laptop', page: '"><script>' })).j.url.includes('script')); assert.equal((await a.call('POST', '/api/peers/go', { name: 'nope' })).j.code, 'link_gone'); assert.equal((await a.call('POST', '/api/peers/go', { name: 'laptop' }, {})).s, 401);
    assert.equal((await a.call('POST', '/api/peers/remove', { name: 'nope' })).s, 404);
  } finally { a.close(); b.close(); }
});

test('linking: from an entry with a login token, again, and what goes wrong', async () => {
  const a = await box('desk'); const b = await box('laptop'); const go = (o) => a.hub.links.link({ mine: a.url, actor: 'ui', ...o });
  try {
    a.config.peers = [{ name: 'mine', url: `${b.url}/`, token: 'LOGIN-laptop', mac: '02:00:00:00:00:01' }];
    assert.deepEqual(await go({ name: 'mine' }), { ok: true, name: 'mine', back: true }); assert.equal(a.config.peers.length, 1); assert.equal(a.config.peers[0].mac, '02:00:00:00:00:01'); assert.ok(a.config.peers[0].token.startsWith('ldp_'), 'the login token is gone');
    const before = a.config.peers[0].token; const code = (await b.call('POST', '/api/pair', {})).j.code; assert.equal((await go({ url: b.url, code })).ok, true); assert.equal(a.config.peers.length, 1); assert.equal(b.config.peers.length, 1, 'again replaces, it does not add'); assert.equal(peerOf({ headers: { authorization: `Bearer ${before}` } }, b.config), null, 'the old key is dead');
    // removed over there: refused here, and switching leads to its sign-in page
    b.config.peers = []; assert.equal((await pollPeer(a.config.peers[0])).code, 'rejected'); assert.deepEqual(await a.hub.links.go({ name: 'mine', page: 'ai' }), { ok: true, url: `${b.url}/#ai`, signedIn: false });
    a.config.peers = [{ name: 'ro', url: b.url, token: 'READ-laptop' }]; assert.equal((await go({ name: 'ro' })).code, 'link_need_code'); assert.equal((await a.hub.links.go({ name: 'ro' })).signedIn, false);
    a.config.peers = []; assert.equal((await go({ url: b.url })).code, 'link_need_code'); assert.equal((await go({ url: b.url, code: 'AAAA-AAAA' })).code, 'pair_wrong'); assert.equal((await go({ url: 'ftp://x', code: 'x' })).code, 'link_bad_url'); assert.equal((await go({ url: b.url, code: 'x', mine: null })).code, 'link_no_url');
    assert.equal((await go({ url: a.url, code: 'x' })).code, 'link_self'); const own = (await a.call('POST', '/api/pair', {})).j.code; assert.equal((await go({ url: a.url, code: own, mine: 'https://desk.example:8800' })).code, 'link_self', 'its own address under another name');
    const old = new Links({ config: { peers: [] }, save() {}, name: () => 'x', fetchImpl: async () => Response.json({ error: 'login required' }, { status: 401 }) }); assert.equal((await old.link({ url: 'nas', code: 'x', mine: a.url })).code, 'link_old');
    const off = new Links({ config: { peers: [{ name: 'n', url: 'http://nas:8800', token: 't' }] }, save() {}, name: () => 'x', fetchImpl: async () => { throw new TypeError('fetch failed'); } }); assert.equal((await off.link({ url: 'nas', code: 'x', mine: a.url })).code, 'link_silent'); assert.equal((await off.go({ name: 'n' })).code, 'peer_silent');
    // refusals never look like "signed out" to the page
    assert.equal((await a.call('POST', '/api/peers/link', { url: b.url, code: 'x' })).s, 409); assert.equal((await a.call('POST', '/api/peers/link', { url: b.url, code: 'x' }, {})).s, 401);
  } finally { a.close(); b.close(); }
});

test('linking: exports carry no key, and an import keeps this one\'s own', () => {
  const cur = { peers: [{ name: 'n', url: 'https://n', token: 'ldp_SECRET', linkKey: 'sha256:HASH' }] }; const out = redactConfig(cur); assert.deepEqual(out.peers, [{ name: 'n', url: 'https://n' }]); assert.equal(keepSecrets(out, cur).peers[0].linkKey, 'sha256:HASH');
});
