// Files between computers: names, pieces, breaks, room, and the way through a
// third one. Real folders, real servers, nothing outside a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server/http.js';
import { DEFAULTS, merge } from '../src/config.js';
import { Links } from '../src/link.js';
import { Fleet } from '../src/fleet.js';
import { Via } from '../src/server/via.js';
import { Moves, PIECE, SPARE, Share, cleanName, freeName } from '../src/share.js';

const quiet = { warn() {}, error() {}, log() {} }; const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `ld-share-${n}-`)); const clean = (...l) => l.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); const until = async (f, ms = 15000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('waited too long'); await new Promise((ok) => setTimeout(ok, 15)); } };
const mk = (dir, o = {}) => { let kept = null; const s = new Share({ config: { share: { dir, ...o.share } }, load: () => kept, save: (d) => { kept = JSON.parse(JSON.stringify(d)); }, room: () => 500 * SPARE, trash: async (l) => l.map((p) => { fs.rmSync(p); return { path: p, gone: true }; }), ...o }); s.kept = () => kept; return s; };

test('share: a name cannot leave the folder, hide what it is, or upset a system', () => {
  for (const [a, b] of [['a.txt', 'a.txt'], ['../../x.txt', 'x.txt'], ['C:\\Windows\\x.dll', 'x.dll'], ['..', ''], ['', ''], ['con.txt', '_con.txt'], ['a<b>:c?.md', 'a_b__c_.md'], ['x. . ', 'x'], ['報告 2026.pdf', '報告 2026.pdf'], ['photo\u202egpj.exe', 'photogpj.exe'], ['aaaaaaaaaaaa.ldpart', '_aaaaaaaaaaaa.ldpart'], ['a\u0000b', 'ab'], ['.env', '.env']]) assert.equal(cleanName(a), b, a);
  const long = cleanName(`${'很長'.repeat(200)}.tar`); assert.ok(Buffer.byteLength(long) <= 200 && long.endsWith('.tar') && !long.includes('\ufffd'));
  const d = tmp('n'); fs.writeFileSync(path.join(d, 'a.txt'), ''); assert.equal(freeName(d, 'a.txt'), 'a (2).txt'); fs.writeFileSync(path.join(d, 'a (2).txt'), ''); assert.equal(freeName(d, 'a.txt'), 'a (3).txt'); assert.equal(freeName(d, 'b'), 'b'); clean(d);
});

test('share: pieces in order, a break goes on where it stopped, nothing is written over', async () => {
  const d = tmp('p'); const s = mk(d); const data = crypto.randomBytes(5000); const f = { name: 'big.bin', size: 5000, mark: 'big|1', from: 'desk' };
  const a = s.begin(f); assert.equal(a.at, 0); assert.equal((await s.add(a.id, 0, data.subarray(0, 2000))).at, 2000); assert.deepEqual(s.list().files, [], 'half a file is not a file'); assert.equal(s.list().coming[0].at, 2000);
  assert.deepEqual(await s.add(a.id, 0, data.subarray(0, 2000)).then((r) => [r.code, r.at]), ['place', 2000], 'the same piece twice'); assert.equal((await s.add(a.id, 2000, Buffer.alloc(4000))).code, 'bad', 'more than it said'); assert.equal((await s.add('ffffffffffff', 0, data)).code, 'gone');
  const again = mk(d, { load: s.kept }); const b = again.begin(f); assert.deepEqual([b.id, b.at], [a.id, 2000], 'after a restart too'); const two = await Promise.all([again.add(b.id, 2000, data.subarray(2000)), again.add(b.id, 2000, data.subarray(2000))]); assert.deepEqual(two.map((x) => x.code || x.name), ['big.bin', 'busy']);
  assert.ok(fs.readFileSync(path.join(d, 'big.bin')).equals(data)); const c = again.begin(f); assert.equal(c.at, 0); assert.equal((await again.add(c.id, 0, data)).name, 'big (2).bin'); assert.ok(fs.readFileSync(path.join(d, 'big.bin')).equals(data)); assert.equal(again.list().files[0].from, 'desk'); assert.equal(again.begin({ name: 'empty', size: 0 }).name, 'empty');
  const x = again.begin({ name: 'x', size: 9, mark: 'x' }); assert.equal(again.drop(x.id).ok, true); assert.deepEqual(fs.readdirSync(d).filter((n) => n.endsWith('.ldpart')), []); clean(d);
});

test('share: room, size, switched off, and what can be fetched or removed', async () => {
  const d = tmp('r'); let room = 2 * SPARE; const s = mk(d, { room: () => room, share: { maxGB: 1.5 } }); assert.equal(s.begin({ name: 'a', size: SPARE + 1 }).code, 'full'); room = 900 * SPARE; assert.equal(s.begin({ name: 'a', size: 2 * SPARE }).code, 'too-big'); for (const size of [-1, NaN, 1.5, '5x']) assert.equal(s.begin({ name: 'a', size }).code, 'bad'); assert.equal(mk(d, { share: { enabled: false } }).begin({ name: 'a', size: 1 }).code, 'off');
  fs.writeFileSync(path.join(d, 'in.txt'), 'inside'); const out = tmp('o'); fs.writeFileSync(path.join(out, 'out.txt'), 'outside'); for (const n of ['../in.txt', path.join(out, 'out.txt'), `../${path.basename(out)}/out.txt`, '', null, '.', '..', 'nope']) assert.equal(s.file(n), null, String(n)); let linked = true; try { fs.symlinkSync(path.join(out, 'out.txt'), path.join(d, 'way-out.txt')); } catch { linked = false; } if (linked) assert.equal(s.file('way-out.txt'), null, 'a link out of the folder');
  assert.equal((await s.read('in.txt', 2, 3)).toString(), 'sid'); assert.equal((await s.read('in.txt', 99)).length, 0); assert.equal((await s.remove('in.txt')).ok, true); assert.equal((await s.remove('in.txt')).code, 'gone'); fs.writeFileSync(path.join(d, 'stay'), 'x'); const nobin = mk(d, { trash: async (l) => l.map((p) => ({ path: p, gone: false })) }); assert.equal((await nobin.remove('stay')).code, 'no-bin'); assert.ok(fs.existsSync(path.join(d, 'stay')), 'without a recycle bin it stays');
  assert.equal(Share.folder('relative').code, 'folder'); assert.equal(Share.folder(path.parse(d).root).code, 'folder'); assert.equal(Share.folder(path.join(d, 'a', 'b')).code, 'folder'); assert.equal(Share.folder(path.join(d, 'new')).dir, path.join(d, 'new')); assert.equal(Share.folder('').dir, ''); clean(d, out);
});

async function box(name) {
  const dir = tmp(name); const config = merge(DEFAULTS, { auth: { token: `LOGIN-${name}`, readToken: `READ-${name}` }, peers: [], share: { dir } }); const hears = [];
  const hub = { on: (k, f) => hears.push([k, f]), emit: (k, x) => hears.forEach(([n, f]) => n === k && f(x)), audit() {}, services: [], projects: [], config, peers: {}, state: { host: name, statuses: {}, tailscale: { serve: [] } } };
  hub.pollPeers = async () => {}; hub.links = new Links({ config, name: () => name, save: (p) => { config.peers = p; }, poll: hub.pollPeers, audit() {}, wait: 4000 }); hub.via = new Via(); hub.fleet = new Fleet({ hub, via: hub.via }); hub.share = mk(dir); hub.moves = new Moves({ share: hub.share, via: hub.via, wait: () => new Promise((ok) => setTimeout(ok, 20)) });
  const server = createServer({ hub, config, logger: quiet }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}`; const H = { authorization: `Bearer LOGIN-${name}`, 'x-localdeck': '1' };
  const call = async (method, p, body, headers = H) => { const r = await fetch(url + p, { method, redirect: 'manual', headers: { ...(Buffer.isBuffer(body) ? {} : { 'content-type': 'application/json' }), ...headers }, body: Buffer.isBuffer(body) ? body : body ? JSON.stringify(body) : undefined }); const b = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(b); } catch { /* a file */ } return { s: r.status, j, b, h: r.headers }; };
  return { name, dir, hub, url, call, config, close: () => { server.closeAllConnections(); server.close(); clean(dir); } };
}
const pair = async (a, b) => { const { code } = (await b.call('POST', '/api/pair', {})).j; assert.equal((await a.hub.links.link({ url: b.url, code, mine: a.url, actor: 'ui' })).ok, true); };

test('share: from a browser through one computer to another, and between two others', async () => {
  const [a, b, c] = await Promise.all(['desk', 'laptop', 'nas'].map(box));
  try {
    await pair(a, b); await pair(a, c); const data = crypto.randomBytes(PIECE + 70000); const at = '/at/laptop/api/share';
    const g = (await a.call('POST', `${at}/begin`, { name: '影片.mp4', size: data.length, mark: 'm', from: 'phone' })).j; assert.equal(g.at, 0); assert.equal((await a.call('POST', `${at}/add/${g.id}?at=0`, data.subarray(0, PIECE))).j.at, PIECE); assert.equal((await a.call('POST', `${at}/add/${g.id}?at=0`, data.subarray(0, 10))).j.at, PIECE, 'told where to go on'); const end = (await a.call('POST', `${at}/add/${g.id}?at=${PIECE}`, data.subarray(PIECE))).j; assert.deepEqual([end.done, end.name], [true, '影片.mp4']);
    assert.ok(fs.readFileSync(path.join(b.dir, '影片.mp4')).equals(data)); const l = (await a.call('GET', at)).j; assert.deepEqual([l.n, l.files[0].from, l.files[0].size], [1, 'phone', data.length]);
    const down = await a.call('GET', `${at}/file?name=${encodeURIComponent('影片.mp4')}`); assert.ok(down.b.equals(data)); assert.match(down.h.get('content-disposition'), /^attachment; filename\*=UTF-8''%E5%BD%B1/); assert.equal((await a.call('GET', `${at}/file?name=..%2F..%2Fpackage.json`)).s, 404);
    // laptop -> nas: the two do not know each other, desk passes it on
    assert.equal((await a.call('POST', '/api/share/send', { name: '影片.mp4', from: 'laptop', to: 'nas' })).s, 200); await a.hub.moves.done; const m = (await a.call('GET', '/api/share')).j.moves[0]; assert.deepEqual([m.state, m.from, m.to, m.at], ['done', 'laptop', 'nas', data.length]); assert.ok(fs.readFileSync(path.join(c.dir, '影片.mp4')).equals(data)); assert.equal(c.hub.share.list().files[0].from, 'laptop');
    assert.equal((await a.call('POST', '/api/share/send', { name: '影片.mp4', from: 'nas', to: '' })).s, 200); await a.hub.moves.done; assert.ok(fs.readFileSync(path.join(a.dir, '影片.mp4')).equals(data)); assert.equal((await a.call('POST', '/api/share/send', { name: 'x', from: 'nas', to: 'who' })).j.code, 'gone'); await a.call('POST', '/api/share/send', { name: 'not-there', from: '', to: 'nas' }); await a.hub.moves.done; assert.equal(a.hub.moves.list().find((x) => x.name === 'not-there').code, 'gone');
    // only for who is signed in, and only from the page itself
    for (const [box2, p] of [[a, '/api/share'], [a, at], [b, '/api/share/file?name=x']]) assert.equal((await box2.call('GET', p, null, {})).s, 401, p); assert.equal((await b.call('GET', '/api/share', null, { authorization: 'Bearer READ-laptop' })).s, 401); assert.equal((await b.call('POST', '/api/share/begin', { name: 'x', size: 1 }, { authorization: 'Bearer LOGIN-laptop' })).s, 403); assert.equal((await b.call('POST', '/api/share/begin', { name: 'x', size: 1 }, { authorization: `Bearer ${a.config.peers[0].token}`, 'x-localdeck': '1' })).s, 401, 'the key of a linked computer alone is not a login');
  } finally { a.close(); b.close(); c.close(); }
});

test('share: when the other one drops off half way, it goes on; stopping leaves nothing behind', async () => {
  const [a, b] = await Promise.all(['one', 'two'].map(box));
  try {
    await pair(a, b); const data = crypto.randomBytes(PIECE * 2 + 5); fs.writeFileSync(path.join(a.dir, 'long.bin'), data); const real = a.hub.via.piece.bind(a.hub.via); let n = 0; a.hub.via.piece = (...x) => (++n === 2 || n === 3 ? Promise.resolve({ code: 'peer_silent' }) : real(...x));
    a.hub.moves.start({ name: 'long.bin', from: { name: 'one', peer: null }, to: { name: 'two', peer: a.config.peers[0] } }); await a.hub.moves.done; assert.equal(a.hub.moves.list()[0].state, 'done'); assert.ok(n >= 5); assert.ok(fs.readFileSync(path.join(b.dir, 'long.bin')).equals(data)); assert.deepEqual(fs.readdirSync(b.dir), ['long.bin']);
    let go; a.hub.via.piece = async (...x) => { await new Promise((ok) => { go = ok; }); return real(...x); }; const m = a.hub.moves.start({ name: 'long.bin', from: { name: 'one', peer: null }, to: { name: 'two', peer: a.config.peers[0] } }); await until(() => go); a.hub.moves.stop(m.id); go(); await a.hub.moves.done; assert.equal(a.hub.moves.list().find((x) => x.id === m.id).state, 'stopped'); assert.deepEqual(fs.readdirSync(b.dir), ['long.bin']);
  } finally { a.close(); b.close(); }
});
