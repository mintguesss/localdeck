// What a stranger, a broken program or somebody else's web page can send.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createServer } from '../src/server/http.js';
import { fromElsewhere, ownName } from '../src/server/pair.js';
import { createModelProxy } from '../src/gpu/proxy.js';
import { door } from '../src/preview.js';
import { loadConfig, saveConfig } from '../src/config.js';
import { stopService } from '../src/services.js';
import { Hub } from '../src/hub.js';

const quiet = { log() {}, warn() {}, error() {} };
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const raw = (port, text) => new Promise((r) => { const s = net.connect(port, '127.0.0.1', () => s.write(text)); let b = ''; s.on('data', (d) => { b += d; }); s.on('error', () => r(b || 'reset')); s.on('close', () => r(b)); setTimeout(() => s.destroy(), 1500).unref(); });
const ask = (port, head) => raw(port, `${head}\r\nConnection: close\r\n\r\n`).then((t) => Number(t.split(' ')[1]) || t);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ld-hard-'));

test('which names no web page can point here', () => {
  for (const h of ['', 'localhost:8800', '127.0.0.1:8800', '[::1]:8800', '192.168.1.4', 'my-pc', 'host.docker.internal:8800', 'my-pc.tail1.ts.net', 'nas.local']) assert.ok(ownName(h), h);
  for (const h of ['evil.example:8800', 'localhost.evil.example', '127.0.0.1.nip.io', 'x.ts.net.evil.example']) assert.ok(!ownName(h), h);
  const req = (headers) => ({ headers: { host: '127.0.0.1:8800', ...headers } });
  assert.equal(fromElsewhere(req({})), false); assert.equal(fromElsewhere(req({ origin: 'http://localhost:3000' })), false);
  assert.ok(fromElsewhere(req({ origin: 'https://evil.example' }))); assert.ok(fromElsewhere(req({ origin: 'null' }))); assert.ok(fromElsewhere(req({ 'sec-fetch-site': 'cross-site' }))); assert.ok(fromElsewhere(req({ host: 'evil.example' })));
});

test('the server: nonsense gets an answer and does not end it; only programs here may ask for graphics memory', async () => {
  const hub = new EventEmitter(); Object.assign(hub, { state: { tick: 0, gpu: null, statuses: {} }, services: [], service: () => null, audit() {}, scheduler: { requestLease: async () => ({ decision: 'grant', lease: { id: 'a' } }) } });
  const config = { auth: { token: 'a-long-token' }, server: {}, peers: [], stateDir: tmp() }; const s = createServer({ hub, config, logger: quiet }); const port = await listen(s);
  for (const p of ['//', 'http://[', '/%zz', '/%00']) assert.equal(await ask(port, `GET ${p} HTTP/1.1\r\nHost: x`), 400, p);
  assert.equal(await ask(port, 'GET /api/state HTTP/1.1\r\nHost: x\r\nCookie: a=%zz; ld_session=%zz'), 401);
  assert.equal(await ask(port, 'GET /api/health HTTP/1.1\r\nHost: x'), 200);
  const body = '{"client":"c","mb":10}'; const lease = (more = '', host = `127.0.0.1:${port}`) => raw(port, `POST /api/gpu/lease HTTP/1.1\r\nHost: ${host}\r\nContent-Type: text/plain\r\nContent-Length: ${body.length}\r\n${more}Connection: close\r\n\r\n${body}`).then((t) => Number(t.split(' ')[1]));
  assert.equal(await lease(), 200); assert.equal(await lease('Origin: https://evil.example\r\n'), 401); assert.equal(await lease('', 'evil.example'), 401); assert.equal(await lease('X-Forwarded-For: 100.64.0.9\r\n'), 401);
  s.closeAllConnections(); s.close();
});

test('the model proxy: a cut-off or broken request does not end it, and a page elsewhere gets no room made', async () => {
  const up = http.createServer((q, r) => { q.resume(); r.setHeader('content-type', 'application/json'); r.end(q.url === '/api/tags' ? '{"models":[{"name":"m","size":1048576}]}' : '{"models":[]}'); }); const at = await listen(up); let leases = 0;
  const hub = { state: {}, services: [], audit() {}, calls: { add() {} }, scheduler: { requestLease: async () => { leases++; return { decision: 'grant', lease: { id: 'a' } }; }, releaseLease() {} } };
  const s = createModelProxy({ hub, config: { proxy: { ollama: { upstream: `http://127.0.0.1:${at}` } } }, logger: quiet }); const port = await listen(s);
  assert.equal(await ask(port, 'GET // HTTP/1.1\r\nHost: localhost'), 400); assert.equal(await ask(port, 'GET /api/tags HTTP/1.1\r\nHost: evil.example'), 403);
  await new Promise((r) => { const c = net.connect(port, '127.0.0.1', () => { c.write('POST /api/chat HTTP/1.1\r\nHost: localhost\r\nContent-Length: 500\r\n\r\n{"m'); setTimeout(() => { c.destroy(); r(); }, 50); }); });
  const chat = (headers) => fetch(`http://127.0.0.1:${port}/api/chat`, { method: 'POST', headers, body: '{"model":"m"}' }).then((r) => r.status);
  assert.equal(await chat({}), 200); assert.equal(leases, 1); assert.equal(await chat({ origin: 'https://evil.example' }), 200); assert.equal(leases, 1);
  s.closeAllConnections(); s.close(); up.closeAllConnections(); up.close();
});

test('the door for other devices: nonsense does not end it, and it stays shut without the key', async () => {
  const s = door({ host: '127.0.0.1', port: 9, key: 'k'.repeat(24) }); const port = await listen(s);
  assert.equal(await ask(port, 'GET // HTTP/1.1\r\nHost: x'), 400); assert.equal(await ask(port, 'GET / HTTP/1.1\r\nHost: x'), 403); s.closeAllConnections(); s.close();
});

test('the config holds the login token: only its owner may read it', { skip: process.platform === 'win32' }, () => {
  const f = path.join(tmp(), 'c.json'); fs.writeFileSync(f, JSON.stringify({ auth: { token: 't' } }), { mode: 0o644 }); saveConfig(loadConfig(f), { ui: { x: 1 } }); assert.equal(fs.statSync(f).mode & 0o077, 0);
});

test('stopping waits until the port is free again', { skip: process.platform === 'win32' }, async () => {
  const { spawn } = await import('node:child_process'); const c = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>setTimeout(()=>process.exit(),400));require('http').createServer().listen(0,'127.0.0.1',function(){console.log(this.address().port)})"]);
  const port = Number(await new Promise((r) => c.stdout.once('data', r))); const s = { id: 'x', ports: [port], startup: { type: 'command' } };
  const r = await stopService(s, { listen: [{ port, pid: c.pid, addr: '127.0.0.1' }], processes: [{ pid: c.pid, ppid: 1, name: 'node' }] }); assert.equal(r.ok, true); assert.equal(await ask(port, 'GET / HTTP/1.1\r\nHost: x'), 'reset');
});

test('a service that is still coming up is waited for, not started a second time', async () => {
  const dir = tmp(); const f = path.join(dir, 'c.json'); fs.writeFileSync(f, JSON.stringify({ auth: { token: 't' }, stateDir: dir, services: [{ id: 'db', name: 'DB' }, { id: 'api', name: 'API', dependsOn: ['db'] }] }));
  const hub = new Hub(loadConfig(f), { logger: quiet }); hub.pollMs = 5; hub.tick = async () => {}; const up = new Set(); const calls = [];
  hub.isUpNow = async (s) => up.has(s.id); hub.scheduler.exec = { startService: async (s) => { calls.push(s.id); setTimeout(() => up.add(s.id), 60); return { ok: true, message: 'ok' }; } };
  assert.equal((await hub.act('db', 'start')).ok, true); assert.equal((await hub.act('api', 'start')).ok, true); assert.deepEqual(calls, ['db', 'api']);
  // gone again right after: then it is started, not waited for forever
  up.clear(); hub.startedAt.set('db', Date.now() - 19950); assert.equal((await hub.act('api', 'start')).ok, true); assert.deepEqual(calls.slice(2), ['db', 'api']); hub.stop();
});
