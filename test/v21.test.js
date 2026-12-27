// 0.21: no false crash from half a reading, settings proposed from what was seen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Sockets, parseTalks } from '../src/platform/windows.js';
import { parseLsofTalks, parseSsTalks } from '../src/platform/posix.js';
import { answers } from '../src/collectors/health.js';
import { Advisor, findHealth, healthTips, modeTips, needTips, restartTips } from '../src/advice.js';
import { Hub } from '../src/hub.js';
import { loadConfig } from '../src/config.js';

const quiet = { warn() {}, error() {}, log() {} }; const DAY = 86400000;
const hubWith = (services) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-21-')); const file = path.join(dir, 'config.json'); fs.writeFileSync(file, JSON.stringify({ auth: { token: 't' }, services })); const hub = new Hub(loadConfig(file, {}), { logger: quiet }); hub.notify = () => {}; return { hub, file, gone: () => fs.rmSync(dir, { recursive: true, force: true }) }; };
const listen = async (fn = (q, r) => r.end('ok')) => { const s = http.createServer(fn); await new Promise((r) => s.listen(0, '127.0.0.1', r)); return s; };

test('ports: when one half of the reading fails, that half counts as it was', async () => {
  const V4 = '  TCP    0.0.0.0:8000   0.0.0.0:0   LISTENING   42\n  TCP    127.0.0.1:50001   127.0.0.1:8000   ESTABLISHED   77'; const V6 = '  TCP  [::]:3187  [::]:0  LISTENING  7'; let bad = ''; let asked = 0;
  const s = new Sockets({ exec: async (f, a) => { asked++; return a[2] === bad ? { ok: false, stdout: '' } : { ok: true, stdout: a[2] === 'TCP' ? V4 : V6 }; } }); const ports = async () => (await s.read()).listen.map((l) => l.port).sort();
  assert.deepEqual((await s.read()).talks, [{ pid: 77, port: 8000 }]); bad = 'TCP'; assert.deepEqual(await ports(), [3187, 8000], 'IPv4 failed'); bad = 'TCPv6'; assert.deepEqual(await ports(), [3187, 8000], 'IPv6 failed'); bad = ''; asked = 0; await s.read(); assert.equal(asked, 2, 'nothing is asked twice when all is well');
  const cut = new Sockets({ exec: async (f, a) => ({ ok: a[2] === 'TCPv6' ? true : false, stdout: a[2] === 'TCPv6' ? '' : V4 }) }); assert.deepEqual((await cut.read()).listen, [], 'an answer cut off by the timeout is no answer');
});

test('ports: who talks to whom', () => {
  assert.deepEqual(parseTalks('  TCP  127.0.0.1:50001  127.0.0.1:8000  ESTABLISHED  9\n  TCP  192.168.1.5:50002  142.250.1.1:443  ESTABLISHED  9\n  TCP  [::1]:50003  [::1]:11434  ESTABLISHED  12'), [{ pid: 9, port: 8000 }, { pid: 12, port: 11434 }]);
  assert.deepEqual(parseSsTalks('0      0      127.0.0.1:50001    127.0.0.1:8000  users:(("node",pid=9,fd=21))\n0 0 10.0.0.2:22 10.0.0.9:51515\n0 0 [::ffff:127.0.0.1]:50009 [::ffff:127.0.0.1]:9000 users:(("py",pid=4,fd=3))'), [{ pid: 9, port: 8000 }, { pid: 4, port: 9000 }]);
  assert.deepEqual(parseLsofTalks('p9\nn127.0.0.1:50001->127.0.0.1:8000\nn192.168.1.5:50002->1.2.3.4:443\np4\nn[::1]:1->[::1]:2'), [{ pid: 9, port: 8000 }, { pid: 4, port: 2 }]);
});

test('services: one that still answers at its port has not stopped, whatever the list says', async () => {
  const srv = await listen(); const port = srv.address().port; const { hub, gone } = hubWith([{ id: 'a', ports: [port] }, { id: 'b', ports: [1] }]);
  const st = (id, p, up) => ({ id, up, partial: false, pids: up ? [5] : [], memMB: up ? 90 : 0, vramMB: 0, ports: [{ port: p, up, pid: up ? 5 : null }] }); hub.prevStatuses = { a: st('a', port, true), b: st('b', 1, true) };
  const now = { a: st('a', port, false), b: st('b', 1, false) }; await hub.standsAfterAll(now); assert.equal(now.a.up, true); assert.equal(now.a.memMB, 90); assert.equal(now.a.ports[0].up, true); assert.equal(now.b.up, false);
  // one that listens on a single outer address is knocked at there
  const asked = []; hub.prevStatuses = { c: { ...st('c', 9, true), ports: [{ port: 9, up: true, addr: '100.64.0.7' }] } }; const out = { c: st('c', 9, false) }; await hub.standsAfterAll(out, async (p, o) => { asked.push(p, ...o.hosts); return o.hosts.includes('100.64.0.7'); }); assert.equal(out.c.up, true); assert.deepEqual(asked, [9, '127.0.0.1', '::1', '100.64.0.7']);
  hub.prevStatuses = { a: st('a', port, true) }; hub.userStopped.add('a'); const later = { a: st('a', port, false) }; await hub.standsAfterAll(later); assert.equal(later.a.up, false, 'one the owner stopped is not asked');
  srv.close(); await new Promise((r) => setTimeout(r, 30)); assert.equal(await answers(port), false); gone();
});

test('tips: starting again is proposed for what stays down, not for what comes back by itself', () => {
  const now = Date.parse('2026-12-28T12:00:00Z'); const at = (d, back) => ({ at: new Date(now - d * DAY).toISOString(), ...(back ? { back: new Date(now - d * DAY + back * 60000).toISOString() } : {}) });
  const S = (id, x = {}) => ({ id, startup: { type: 'scheduled-task', task: id }, ...x }); const crashes = { a: [at(1), at(3)], b: [at(1, 1), at(2, 1), at(3, 2)], c: [at(1.2), at(2.2)], d: [at(1.4), at(2.4)], e: [at(20), at(30)], f: [at(1.6), at(2.6)] };
  const l = restartTips({ services: [S('a'), S('b'), S('c', { restart: { onCrash: true } }), S('d', { startup: { type: 'none' } }), S('e'), S('f', { optional: true })], crashes, now });
  assert.deepEqual(l.map((x) => [x.x, x.n, x.days]), [['a', 2, [1, 3]]]); assert.deepEqual(l[0].set, [{ id: 'a', restart: { onCrash: true, maxPerHour: 3, delaySec: 5 } }]);
});

test('tips: two that belong together', () => {
  const now = Date.now(); const at = (h, s = 0) => ({ at: new Date(now - h * 3600000 + s * 1000).toISOString() }); const services = [{ id: 'shop' }, { id: 'shop-worker' }, { id: 'other' }, { id: 'db' }];
  const crashes = { shop: [at(1), at(5), at(9)], 'shop-worker': [at(1, 8), at(5, 8), at(9), at(12)], other: [at(1), at(30), at(40), at(50)] };
  const l = needTips({ services, crashes, now }); assert.equal(l.length, 1); assert.deepEqual([l[0].kind, l[0].x, l[0].y, l[0].n], ['together', 'shop', 'shop-worker', 3]); assert.deepEqual(l[0].set, [{ id: 'shop', dependsOn: ['shop-worker'] }]); assert.deepEqual(l[0].or, [{ id: 'shop-worker', dependsOn: ['shop'] }]);
  const talks = { 'shop>db': { n: 5, at: now }, 'other>db': { n: 2, at: now }, 'shop-worker>shop': { n: 9, at: now }, 'shop>shop-worker': { n: 9, at: now } }; const m = needTips({ services, crashes, talks, now });
  assert.deepEqual(m.map((x) => [x.kind, x.x, x.y]), [['talks', 'shop', 'db'], ['together', 'shop', 'shop-worker']], 'talking both ways says nothing about who comes first');
  assert.deepEqual(needTips({ services: [{ id: 'shop', dependsOn: ['mid'] }, { id: 'mid', dependsOn: ['db'] }, { id: 'db' }], crashes: {}, talks: { 'db>shop': { n: 9, at: now } }, now }), [], 'never a circle');
});

test('tips: a mode for what is started together on three days', () => {
  const now = new Date(2026, 11, 28, 20).getTime(); const day = (d, ...l) => l.map(([op, id], i) => ({ t: now - d * DAY + i * 60000, id, op })); const services = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const acts = [...day(9, ['stop', 'c'], ['start', 'a'], ['start', 'b']), ...day(6, ['start', 'b'], ['start', 'a'], ['stop', 'c']), ...day(5, ['start', 'a']), ...day(2, ['start', 'a'], ['start', 'b'], ['stop', 'c'])];
  const l = modeTips({ services, acts, now }); assert.deepEqual(l.map((x) => [x.start, x.stop, x.n]), [[['a', 'b'], ['c'], 3]]); assert.deepEqual(modeTips({ services, acts, now, modes: [{ start: ['b', 'a'], stop: ['c'] }] }), []); assert.deepEqual(modeTips({ services, acts: acts.slice(0, 6), now }), []);
});

test('tips: when everything stopped at once, no single service is to blame', () => {
  const now = Date.parse('2026-12-28T00:00:00Z'); const all = (at) => ['a', 'b', 'c', 'd'].map((id) => [id, [{ at }]]); const crashes = Object.fromEntries(all('2026-12-26T07:52:00Z')); crashes.a.push({ at: '2026-12-24T21:28:00Z' }); const services = ['a', 'b', 'c', 'd'].map((id) => ({ id, startup: { type: 'command' } }));
  assert.deepEqual(restartTips({ services, crashes, now }), []); crashes.a.push({ at: '2026-12-23T21:28:00Z' }); assert.deepEqual(restartTips({ services, crashes, now }).map((x) => [x.x, x.n]), [['a', 2]]);
});

test('tips: an address to check is only taken when it answers for itself', async () => {
  const page = (r) => { r.setHeader('content-type', 'text/html'); r.end('<p>'); }; const a = await listen((q, r) => { if (q.url === '/health') { r.setHeader('content-type', 'application/json'); return r.end('{}'); } if (q.url !== '/') { r.statusCode = 404; } page(r); }); const b = await listen((q, r) => page(r)); const c = await listen((q, r) => { r.statusCode = 404; r.end(); });
  assert.equal(await findHealth(a.address().port), `http://127.0.0.1:${a.address().port}/health`); assert.equal(await findHealth(b.address().port), `http://127.0.0.1:${b.address().port}/`, 'a single-page app sends its page for every address'); assert.equal(await findHealth(c.address().port), null); for (const s of [a, b, c]) s.close(); assert.equal(await findHealth(1), null);
  const l = healthTips({ services: [{ id: 'x', ports: [80] }, { id: 'y', ports: [81] }, { id: 'z', ports: [82], health: 'h' }], health: { x: { port: 80, url: 'u' }, y: { port: 90, url: 'old port' }, z: { port: 82, url: 'u' } } }); assert.deepEqual(l[0].set, [{ id: 'x', health: 'u' }]);
});

test('tips: taking one writes the config, a no is remembered', async () => {
  const { hub, file, gone } = hubWith([{ id: 'a', name: 'A', ports: [8000], startup: { type: 'scheduled-task', task: 'A' }, log: 'x.log' }, { id: 'b', ports: [8001], startup: { type: 'scheduled-task', task: 'B' } }]); const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const at = (d) => ({ at: new Date(Date.now() - d * DAY).toISOString() }); hub.crashes = { a: [at(1), at(2)], b: [at(3), at(4)] }; hub.tick = async () => {}; hub.advise(); assert.deepEqual(hub.advisor.list.map((x) => x.key), ['restart:a', 'restart:b']);
  assert.equal(hub.takeTip('restart:zzz').ok, false); assert.equal(hub.takeTip('restart:a').ok, true); assert.deepEqual(saved().services[0].restart, { onCrash: true, maxPerHour: 3, delaySec: 5 }); assert.equal(saved().services[0].log, 'x.log'); assert.equal(saved().services[1].restart, undefined); assert.deepEqual(hub.advisor.list.map((x) => x.key), ['restart:b']);
  assert.equal(hub.dropTip('restart:b').ok, true); assert.deepEqual(hub.advise(), []);
  let kept = null; const adv = new Advisor({ save: (d) => { kept = structuredClone(d); } }); const services = [{ id: 'a', ports: [1] }, { id: 'b', ports: [2] }, { id: 'me', self: true, ports: [3] }]; const st = { a: { pids: [10] }, b: { pids: [20] }, me: { pids: [30] } };
  for (let i = 0; i < 5; i++) { adv.now = () => Date.parse('2026-12-28T00:00:00Z') + i * 3600000; adv.savedAt = 0; adv.heard([{ pid: 10, port: 2 }, { pid: 10, port: 2 }, { pid: 30, port: 1 }, { pid: 99, port: 1 }], st, services); } assert.deepEqual(Object.entries(kept.talks).map(([k, v]) => [k, v.n]), [['a>b', 5]]);
  await new Promise((r) => setTimeout(r, 600)); gone();
});
