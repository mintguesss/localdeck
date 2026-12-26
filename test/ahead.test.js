import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { ahead, recall, remember } from '../web/ahead.js';
import { Computer } from '../src/computer/index.js';
import { survey, sizeOf } from '../src/computer/cleanup.js';
import { createServer } from '../src/server/http.js';
import { DEFAULTS, merge } from '../src/config.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

test('a page opens with the last answer and is drawn again only for something new', () => {
  assert.equal(recall('x'), null); assert.equal(remember('x', { at: 1, items: [1] }), true); assert.deepEqual(recall('x').items, [1]);
  assert.equal(remember('x', { at: 2, items: [1] }), false, 'only the time is new'); assert.equal(remember('x', { at: 2, items: [1], renewing: true }), true, 'says that a new list is being made');
  assert.equal(remember('x', { at: 3, items: [2] }), true); assert.equal(remember('l', [1]), true); assert.equal(remember('l', [1]), false);
});

test('fetching ahead: one after the other, a failure does not stop the rest, and nothing while the page is hidden', async () => {
  const log = []; let on = 0; const job = (n, bad) => async () => { on++; assert.equal(on, 1); await new Promise((r) => setTimeout(r, 3)); on--; log.push(n); if (bad) throw new Error('no'); };
  assert.equal(await ahead([job(1), job(2, true), job(3)], { calm: async () => {}, stop: () => false }), 2); assert.deepEqual(log, [1, 2, 3]);
  assert.equal(await ahead([job(4)], { calm: async () => {}, stop: () => true }), 0); assert.equal(log.length, 3);
});

test('index.html names every module of the page, and no other', () => {
  const seen = new Set(); const walk = (f) => { if (seen.has(f)) return; seen.add(f); for (const m of fs.readFileSync(path.join(WEB, f), 'utf8').matchAll(/^\s*(?:import|export)\s[^;]*?from\s+'(\.[^']+)'|^import\s+'(\.[^']+)'/gm)) walk(path.posix.join(path.posix.dirname(f), m[1] || m[2])); }; walk('app.js'); seen.delete('app.js');
  assert.deepEqual([...fs.readFileSync(path.join(WEB, 'index.html'), 'utf8').matchAll(/modulepreload" href="([^"]+)"/g)].map((m) => m[1]).sort(), [...seen].sort());
});

const pc = () => { const files = {}; let t = 1e12; const hub = { config: { stateDir: os.tmpdir() }, state: {}, services: [], projects: [], logger: { warn() {} }, loadJson: (n, d) => files[n] ?? d, saveJson: (n, v) => { files[n] = JSON.parse(JSON.stringify(v)); }, audit() {} }; const c = new Computer(hub, { sys: { platform: 'win32', home: 'C:\\Users\\me', env: {} }, now: () => new Date(t) }); return { c, hub, files, later: (ms) => { t += ms; } }; };

test('slow lists: the last one is the answer at once, a new one is made behind it, and a change drops the old one', async () => {
  const { c, hub, files, later } = pc(); let n = 0; const ends = []; const make = () => { n++; const v = n; return new Promise((ok) => ends.push(() => ok({ v }))); }; const ask = () => c.kept('l', make, 1000); const done = async () => { ends.shift()(); await new Promise((r) => setTimeout(r, 2)); };
  const first = ask(); const both = ask(); assert.equal(n, 1, 'two pages wait for the same list'); await done(); assert.equal((await first).v, 1); assert.equal((await both).v, 1);
  assert.equal(ask().v, 1); assert.equal(ask().renewing, false); assert.equal(n, 1);
  later(2000); const old = ask(); assert.equal(old.v, 1); assert.equal(old.renewing, true); assert.equal(ask().renewing, true); assert.equal(n, 2); await done(); assert.equal(ask().v, 2); assert.equal(ask().renewing, false);
  later(2000); ask(); c.forgetList('l'); const after = ask(); assert.equal(n, 4); await done(); assert.equal(c.lists.l.v, null, 'a list begun before the change does not count'); await done(); assert.equal((await after).v, 4);
  c.forgetList('l', (v) => ({ v: v.v * 10 })); assert.equal(ask().v, 40); assert.equal(ask().at, undefined); await done();
  assert.equal(files['list-l.json'].v.v, 5); const next = new Computer(hub, { sys: c.sys, now: c.now }); assert.equal(next.kept('l', make, 1000).v, 5, 'still there after a restart');
});

test('sizes are the same however many files are looked at at once', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-size-')); let sum = 0; for (let i = 0; i < 90; i++) { const p = path.join(d, 'a' + (i % 7), 'b' + (i % 3)); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, i + '.x'), 'y'.repeat(i)); sum += i; }
  const s = await sizeOf(d); assert.equal(s.bytes, sum); assert.equal(s.files, 90); assert.ok(s.newest > 0); const [t] = await survey([{ id: 'x', dirs: [d] }], {}); assert.equal(t.count, 7); assert.equal(t.bytes, sum); assert.deepEqual(t.items.map((i) => i.bytes), t.items.map((i) => i.bytes).sort((a, b) => b - a));
  assert.deepEqual(await sizeOf(path.join(d, 'none')), { bytes: 0, files: 0, newest: 0 }); fs.rmSync(d, { recursive: true });
});

test('web files: packed for a browser that can, and "still the same" for one that has them', async () => {
  const config = merge(DEFAULTS, { auth: { token: 'T' }, peers: [] }); const server = createServer({ hub: { on() {}, audit() {}, services: [], config, peers: {}, state: {} }, config, logger: { warn() {}, error() {}, log() {} } }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (p, headers = {}, method = 'GET') => new Promise((ok, no) => { http.request({ port: server.address().port, path: p, method, headers }, (r) => { const l = []; r.on('data', (d) => l.push(d)); r.on('end', () => ok({ s: r.statusCode, h: r.headers, b: Buffer.concat(l) })); }).on('error', no).end(); });
  try {
    const file = fs.readFileSync(path.join(WEB, 'app.js')); const plain = await get('/app.js'); assert.equal(plain.s, 200); assert.equal(plain.h['content-encoding'], undefined); assert.ok(plain.b.equals(file)); assert.equal(plain.h['cache-control'], 'no-cache');
    const gz = await get('/app.js', { 'accept-encoding': 'gzip, br' }); assert.equal(gz.h['content-encoding'], 'gzip'); assert.ok(gz.b.length < file.length / 2); assert.ok(zlib.gunzipSync(gz.b).equals(file)); assert.equal(Number(gz.h['content-length']), gz.b.length);
    const same = await get('/app.js', { 'if-none-match': gz.h.etag, 'accept-encoding': 'gzip' }); assert.equal(same.s, 304); assert.equal(same.b.length, 0); assert.equal((await get('/app.js', { 'if-none-match': 'W/"old"' })).s, 200);
    assert.equal((await get('/icon-192.png', { 'accept-encoding': 'gzip' })).h['content-encoding'], undefined, 'pictures are packed already'); assert.match((await get('/no/such/page', { 'accept-encoding': 'gzip' })).h['content-type'], /html/); assert.equal((await get('/..%2f..%2fpackage.json')).h['content-type'], 'text/html; charset=utf-8');
    const head = await get('/app.js', { 'accept-encoding': 'gzip' }, 'HEAD'); assert.equal(head.b.length, 0);
  } finally { server.closeAllConnections(); server.close(); }
});
