import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Guests, KEEP, kindOfDevice } from '../src/guests.js';
import { parseDevices } from '../src/collectors/tailscale.js';
import { createServer } from '../src/server/http.js';
import { DEFAULTS, merge } from '../src/config.js';
import { guestsOf } from '../web/compare.js';

const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';

test('phone, tablet or computer', () => {
  assert.equal(kindOfDevice(PHONE), 'phone'); assert.equal(kindOfDevice(IPHONE, 'iOS'), 'phone'); assert.equal(kindOfDevice(PHONE.replace(' Mobile', '')), 'tablet');
  assert.equal(kindOfDevice(MAC), ''); assert.equal(kindOfDevice(MAC, 'iOS'), 'tablet', 'an iPad says it is a Mac'); assert.equal(kindOfDevice(WIN, 'windows'), ''); assert.equal(kindOfDevice(PHONE, 'windows'), '', 'a computer that pretends'); assert.equal(kindOfDevice('node', 'android'), '');
});

test('names on the tailnet, by address', () => {
  const m = parseDevices({ Self: { DNSName: 'desk.x.ts.net.', TailscaleIPs: ['100.1.1.1'], OS: 'windows' }, Peer: { a: { DNSName: 'my-phone.x.ts.net.', TailscaleIPs: ['100.1.1.2', 'fd7a::2'], OS: 'android' } } });
  assert.deepEqual(m.get('fd7a::2'), { name: 'my-phone', os: 'android' }); assert.equal(m.get('100.1.1.1').name, 'desk'); assert.equal(parseDevices(null).size, 0);
});

test('open while a page is connected, then when it last was, and forgotten after a week', async () => {
  let t = 1e12; let saved = null; let asked = 0; const names = new Map([['100.1.1.2', { name: 'my-phone', os: 'android' }], ['fd7a::2', { name: 'my-phone', os: 'android' }], ['100.1.1.9', { name: 'lap', os: 'windows' }]]);
  const mk = () => new Guests({ now: () => t, load: () => saved, save: (d) => { saved = structuredClone(d); }, look: async () => { asked++; return names; } }); const g = mk(); const page = new EventEmitter(); const quick = new EventEmitter();
  await Promise.all([g.saw('100.1.1.2', PHONE, page), g.saw('100.1.1.2', PHONE, quick)]); assert.equal(asked, 1); quick.emit('close');
  await g.saw('127.0.0.1', PHONE, new EventEmitter()); await g.saw('100.1.1.9', WIN, new EventEmitter()); await g.saw('100.1.1.2', 'node', new EventEmitter());
  t += 3600000; let l = g.list(); assert.deepEqual(l.map((x) => [x.name, x.kind, x.now]), [['my-phone', 'phone', true]], 'computers and this one are not guests'); assert.ok(!JSON.stringify(l).includes('100.1'), 'no address is handed out');
  page.emit('close'); assert.equal(g.list()[0].now, true, 'a page that reconnects does not flicker'); t += 60000; l = g.list(); assert.deepEqual([l[0].now, t - l[0].at], [false, 60000]);
  await g.saw('fd7a::2', PHONE, page); assert.equal(g.list().length, 1, 'the same one by its other address'); page.emit('close');
  assert.equal(mk().list().length, 1, 'kept over a restart'); t += KEEP + 1000; assert.deepEqual(g.list(), []);
});

test('without a tailnet it is still a phone, only without a name', async () => {
  const g = new Guests({ look: async () => { throw new Error('not installed'); } }); await g.saw('192.168.1.7', IPHONE, new EventEmitter()); assert.deepEqual(g.list().map((x) => [x.name, x.kind, x.now]), [['', 'phone', true]]);
});

test('only a request that is signed in counts', async () => {
  const seen = []; const config = merge(DEFAULTS, { auth: { token: 'T' }, peers: [] }); const hub = { on() {}, audit() {}, services: [], config, peers: {}, state: {}, guests: { saw: async (...a) => { seen.push(a.slice(0, 2)); }, list: () => [] } };
  const server = createServer({ hub, config, logger: { warn() {}, error() {}, log() {} } }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (headers) => new Promise((r) => { http.get({ port: server.address().port, path: '/api/none', headers: { 'user-agent': PHONE, 'x-forwarded-for': '100.1.1.2', ...headers } }, (x) => { x.resume(); x.on('end', () => r(x.statusCode)); }); });
  try { assert.equal(await get({}), 401); assert.equal(seen.length, 0); await get({ authorization: 'Bearer T' }); assert.deepEqual(seen, [['100.1.1.2', PHONE]]); } finally { server.close(); server.closeAllConnections?.(); }
});

test('all computers: each device once, open before closed', () => {
  const rows = [{ name: 'desk', ok: true, guests: [{ id: 'a', name: 'my-phone', kind: 'phone', now: false, at: 50 }, { id: 'b', name: 'pad', kind: 'tablet', now: false, at: 90 }] }, { name: 'lap', ok: true, guests: [{ id: 'a', name: 'my-phone', kind: 'phone', now: true, at: 40 }] }, { name: 'off', ok: false, guests: [{ id: 'c', name: 'old', kind: 'phone', now: true, at: 10 }] }, { name: 'older version', ok: true }];
  assert.deepEqual(guestsOf(rows).map((g) => [g.name, g.now, g.on]), [['my-phone', true, 'lap'], ['pad', false, 'desk'], ['old', false, 'off']]); assert.equal(guestsOf(rows, 1).length, 1);
});

test('words on a model wait until its parts stand still', () => {
  const read = (f) => fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'rig', f), 'utf8'); const stage = read('stage.js'); assert.match(stage, /if \(!A\.calm\) return ''/); assert.match(stage, /classList\.toggle\('moving', !calm\)/); assert.match(read('rig.css'), /\.cl-stage\.moving:not\(\.flat\) :is\(\.cl-pin/);
});
