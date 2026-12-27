// Tests for 0.3: read-only widget and metrics, env overrides, busy-aware and
// idle unloading, llama-swap support, and the model library.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import { applyEnv, merge, validate, DEFAULTS } from '../src/config.js';
import { widgetData, metricsText } from '../src/server/widgets.js';
import { createServer } from '../src/server/http.js';
import { GpuScheduler } from '../src/gpu/scheduler.js';
import { resolveUnload, isBusy } from '../src/gpu/unload.js';
import { parseRunning, backend } from '../src/gpu/proxy.js';
import { scanHf, scanFiles, modelRoots, lastCalls, deleteModel, scanModels } from '../src/models.js';

const made = []; process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* in use */ } });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-v03-')); made.push(d); return d; };

function fakeHub() {
  const hub = new EventEmitter();
  hub.services = [
    { id: 'tr', name: 'Transcriber', gpu: { priority: 100 } },
    { id: 'comfy', name: 'ComfyUI "main"', gpu: { priority: 50 } },
    { id: 'web', name: 'Web', optional: false },
  ];
  hub.state = {
    host: 'box', at: '2026-12-22T00:00:00Z', cpuPct: 20, mem: { totalMB: 32000, freeMB: 16000 },
    gpu: { index: 0, name: 'RTX', usedMB: 9000, totalMB: 12000, utilPct: 40, tempC: 60, powerW: 150 },
    statuses: { tr: { up: true, vramMB: 5000, memMB: 900 }, comfy: { up: true, vramMB: 3000 }, web: { up: false } },
    alerts: [{ level: 'warn', title: 'VRAM high' }], disks: [{ name: 'C', freeGB: 100, usedGB: 400 }],
    uptime: { tr: { h24: 100, d7: 99.5, crashes24h: 0 } }, scheduler: { ok: true, deficit: 0, demands: [] },
  };
  hub.scheduler = { leases: new Map() };
  hub.calls = { calls: [{ at: new Date().toISOString(), provider: 'local', model: 'qwen3:8b', ok: true }] };
  return hub;
}

// ---------- config ----------
test('env overrides for Docker: host, port, tokens, state dir', () => {
  const c = applyEnv(merge(DEFAULTS, {}), { LOCALDECK_HOST: '0.0.0.0', LOCALDECK_PORT: '9000', LOCALDECK_TOKEN: 't', LOCALDECK_READ_TOKEN: 'r', LOCALDECK_STATE_DIR: '/data/s' });
  assert.deepEqual([c.server.host, c.server.port, c.auth.token, c.auth.readToken, c.stateDir], ['0.0.0.0', 9000, 't', 'r', '/data/s']);
  assert.equal(applyEnv(merge(DEFAULTS, {}), {}).server.host, '127.0.0.1');
});

test('validate: idleUnloadMin and idleAction', () => {
  const base = merge(DEFAULTS, { services: [{ id: 'a', gpu: { priority: 1, idleUnloadMin: 0 } }, { id: 'b', gpu: { priority: 1, idleUnloadMin: 10, idleAction: 'nuke' } }] });
  const e = validate(base).join('\n');
  assert.match(e, /a: gpu.idleUnloadMin/); assert.match(e, /b: gpu.idleAction/);
});

// ---------- widget & metrics ----------
test('widget data: flat, display strings, no paths or commands', () => {
  const d = widgetData(fakeHub());
  assert.equal(d.vram, '8.8 / 11.7 GB'); assert.equal(d.vramPct, 75);
  assert.equal(d.services, '2/3'); assert.deepEqual(d.down, ['Web']);
  assert.equal(d.topHolder, 'Transcriber 4.9 GB');
  assert.equal(d.status, 'bad');
  assert.doesNotMatch(JSON.stringify(d), /cwd|argv|token|path/i);
});

test('metrics: Prometheus text with escaped labels', () => {
  const m = metricsText(fakeHub());
  assert.match(m, /^# TYPE localdeck_gpu_memory_used_bytes gauge$/m);
  assert.ok(!m.includes('cpu_temperature'), 'nothing is said when nobody knows it'); const warm = fakeHub(); warm.state.cpuC = 61; assert.match(metricsText(warm), /^localdeck_cpu_temperature_celsius 61$/m); assert.equal(widgetData(warm).cpuC, 61); assert.equal(widgetData(fakeHub()).cpuC, null);
  assert.match(m, /^localdeck_gpu_memory_used_bytes\{gpu="0",name="RTX"\} 9437184000$/m);
  assert.match(m, /^localdeck_service_up\{service="web",name="Web"\} 0$/m);
  assert.match(m, /name="ComfyUI \\"main\\""/);
  assert.match(m, /^localdeck_service_uptime_ratio\{service="tr",name="Transcriber",window="7d"\} 0\.995$/m);
  assert.match(m, /^localdeck_alerts\{level="warn"\} 1$/m);
  assert.match(m, /^localdeck_ai_calls_24h\{provider="local",model="qwen3:8b",ok="true"\} 1$/m);
  assert.doesNotMatch(m, /NaN/);
});

test('read token: widget and metrics only, never the admin API', async () => {
  const hub = fakeHub();
  const config = merge(DEFAULTS, { auth: { token: 'admin-token', readToken: 'read-token' } });
  const server = createServer({ hub, config, logger: { warn() {} } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/widget`)).status, 401);
    assert.equal((await fetch(`${base}/api/widget?key=wrong`)).status, 401);
    const w = await fetch(`${base}/api/widget?key=read-token`);
    assert.equal(w.status, 200); assert.equal((await w.json()).services, '2/3');
    assert.equal(w.headers.get('access-control-allow-origin'), '*');
    const m = await fetch(`${base}/metrics`, { headers: { authorization: 'Bearer read-token' } });
    assert.equal(m.status, 200); assert.match(m.headers.get('content-type'), /text\/plain/);
    assert.equal((await fetch(`${base}/metrics`, { headers: { authorization: 'Bearer admin-token' } })).status, 200);
    // the read token opens nothing else
    assert.equal((await fetch(`${base}/api/state`, { headers: { authorization: 'Bearer read-token' } })).status, 401);
    assert.equal((await fetch(`${base}/api/state?key=read-token`)).status, 401);
    // the widget page may be framed; the dashboard may not
    assert.match((await fetch(`${base}/widget`)).headers.get('content-security-policy'), /frame-ancestors \*/);
    assert.match((await fetch(`${base}/`)).headers.get('content-security-policy'), /frame-ancestors 'none'/);
  } finally { server.close(); }
});

// ---------- busy-aware and idle unloading ----------
const comfy = { id: 'comfy', name: 'ComfyUI', ports: [8188], gpu: { priority: 50, peakMB: 8000, preempt: 'unload', unload: 'comfyui', idleUnloadMin: 10 } };
const nobook = { id: 'nb', gpu: { priority: 100, peakMB: 8000, preempt: 'none' } };

function sched({ busy = false, enforce = true, clock }) {
  const calls = [];
  const s = new GpuScheduler({
    config: { gpu: { enforce, safetyMB: 0, restoreAfterSec: 180, busyMaxWaitSec: 300, idleUtilPct: 10 } },
    now: () => new Date(clock.t),
    executors: {
      unload: async (svc) => { calls.push(['unload', svc.id]); return { ok: true, message: 'ok' }; },
      unloadOllama: async () => ({ ok: true }), stopService: async (svc) => { calls.push(['stop', svc.id]); return { ok: true }; }, startService: async () => ({ ok: true }),
      isBusy: async () => (typeof busy === 'function' ? busy() : busy),
    },
  });
  return { s, calls };
}

test('preempting a busy ComfyUI waits for its job, up to busyMaxWaitSec', async () => {
  const clock = { t: Date.parse('2026-12-22T10:00:00Z') }; let busy = true;
  const { s, calls } = sched({ busy: () => busy, clock });
  const args = () => ({ gpu: { totalMB: 12000, usedMB: 11000, utilPct: 90 }, services: [nobook, comfy], statuses: { nb: { up: true, vramMB: 0 }, comfy: { up: true, vramMB: 7000 } }, activeWindows: [{ for: 'nb', mb: 6000, start: '10:00', end: '12:00' }], probes: {} });
  let r = await s.tick(args());
  assert.equal(calls.length, 0); assert.ok(r.executed[0].deferred);
  assert.equal(s.log.filter((l) => l.type === 'deferred').length, 1);
  clock.t += 60000; await s.tick(args());
  assert.equal(calls.length, 0);
  assert.equal(s.log.filter((l) => l.type === 'deferred').length, 1, 'deferral is logged once');
  busy = false; clock.t += 10000; await s.tick(args());
  assert.deepEqual(calls, [['unload', 'comfy']]);
  // still busy past the limit: unload anyway
  const c2 = { t: Date.parse('2026-12-22T10:00:00Z') }; const b = sched({ busy: true, clock: c2 });
  await b.s.tick(args()); c2.t += 301000; await b.s.tick(args());
  assert.deepEqual(b.calls, [['unload', 'comfy']]);
});

test('a lease that needs a busy program to unload waits instead of being granted', async () => {
  const clock = { t: Date.now() }; const { s, calls } = sched({ busy: true, clock });
  const r = await s.requestLease({ client: 'x', mb: 4000, priority: 90 }, { gpu: { totalMB: 12000, usedMB: 10000 }, services: [comfy], statuses: { comfy: { up: true, vramMB: 7000 } } });
  assert.equal(r.decision, 'wait'); assert.match(r.reason, /comfy/); assert.equal(calls.length, 0); assert.equal(s.leases.size, 0);
});

test('idle unloading: after idleUnloadMin with no activity, not while busy or the GPU is working', async () => {
  const clock = { t: Date.parse('2026-12-22T10:00:00Z') }; let busy = false;
  const { s, calls } = sched({ busy: () => busy, clock });
  const st = (util, mb = 6000) => ({ gpu: { totalMB: 24000, usedMB: 8000, utilPct: util }, services: [comfy], statuses: { comfy: { up: true, vramMB: mb } }, activeWindows: [], probes: {} });
  await s.tick(st(0));
  clock.t += 9 * 60000; await s.tick(st(0)); assert.equal(calls.length, 0);
  clock.t += 60000; await s.tick(st(50)); assert.equal(calls.length, 0, 'GPU busy counts as activity');
  clock.t += 9 * 60000; await s.tick(st(0)); assert.equal(calls.length, 0);
  busy = true; clock.t += 2 * 60000; await s.tick(st(0)); assert.equal(calls.length, 0, 'a queued job counts as activity');
  busy = false; clock.t += 11 * 60000; const r = await s.tick(st(0));
  assert.deepEqual(calls, [['unload', 'comfy']]); assert.equal(r.idled[0].reason, 'idle for 10 min');
  clock.t += 60000; await s.tick(st(0)); assert.equal(calls.length, 1, 'once, not every tick');
});

test('idle stop keeps the service down (no automatic restore)', async () => {
  const clock = { t: Date.parse('2026-12-22T10:00:00Z') };
  const { s, calls } = sched({ clock });
  const svc = { id: 'sd', gpu: { priority: 20, peakMB: 6000, preempt: 'stop-service', idleUnloadMin: 1, idleAction: 'stop' } };
  const st = (up) => ({ gpu: { totalMB: 24000, usedMB: 2000, utilPct: 0 }, services: [svc], statuses: { sd: { up, vramMB: up ? 5000 : 0 } }, activeWindows: [], probes: {} });
  await s.tick(st(true)); clock.t += 61000; await s.tick(st(true));
  assert.deepEqual(calls, [['stop', 'sd']]);
  assert.ok(s.preempted.get('sd').idle);
  clock.t += 600000; await s.tick(st(false));
  assert.ok(s.preempted.has('sd'), 'not restarted');
});

test('busy checks: ComfyUI queue, SD WebUI progress, custom spec', async () => {
  const fake = (j) => async () => ({ ok: true, json: async () => j });
  assert.equal(await isBusy(comfy, { fetchImpl: fake({ queue_running: [[1]], queue_pending: [] }) }), true);
  assert.equal(await isBusy(comfy, { fetchImpl: fake({ queue_running: [], queue_pending: [] }) }), false);
  const sd = { id: 'sd', ports: [7860], gpu: { unload: 'sd-webui' } };
  assert.equal(await isBusy(sd, { fetchImpl: fake({ progress: 0, state: { job_count: 1 } }) }), true);
  const own = { id: 'x', url: 'http://127.0.0.1:9000', gpu: { busy: { endpoint: '/status', path: 'jobs', nonEmpty: true } } };
  let seen; const f = async (u) => { seen = u; return { ok: true, json: async () => ({ jobs: [] }) }; };
  assert.equal(await isBusy(own, { fetchImpl: f }), false); assert.equal(seen, 'http://127.0.0.1:9000/status');
  assert.equal(await isBusy({ id: 'y', gpu: {} }), null);
  assert.equal(await isBusy(comfy, { fetchImpl: async () => { throw new Error('down'); } }), null);
});

// ---------- llama-swap ----------
test('llama-swap: unload preset, /running parsing, model sizes from config', async () => {
  const r = resolveUnload({ id: 'ls', ports: [8080], gpu: { unload: 'llama-swap' } });
  assert.deepEqual([r.kind, r.method, r.url], ['http', 'POST', 'http://127.0.0.1:8080/api/models/unload']);
  assert.deepEqual(parseRunning({ running: [{ model: 'qwen', state: 'ready' }, { model: 'old', state: 'stopping' }] }), ['qwen']);
  assert.deepEqual(parseRunning([{ model: 'a' }]), ['a']);
  const be = backend('llamaswap', { upstream: 'http://x', models: { big: 20000 }, defaultMB: 5000 }, async () => ({ json: async () => ({ running: [{ model: 'big', state: 'ready' }] }) }));
  assert.equal(await be.sizeMB('big'), 20000); assert.equal(await be.sizeMB('other'), 5000);
  assert.equal(await be.isLoaded('big'), true); assert.equal(await be.isLoaded('other'), false);
  assert.ok(be.loads.has('/v1/chat/completions'));
});

// ---------- model library ----------
function modelTree() {
  const root = tmp();
  const hf = path.join(root, 'hf');
  fs.mkdirSync(path.join(hf, 'models--org--tiny', 'blobs'), { recursive: true });
  fs.writeFileSync(path.join(hf, 'models--org--tiny', 'blobs', 'abc'), Buffer.alloc(1024));
  fs.mkdirSync(path.join(hf, 'datasets--x--y'), { recursive: true });
  const comfyDir = path.join(root, 'ComfyUI');
  fs.mkdirSync(path.join(comfyDir, 'models', 'checkpoints'), { recursive: true });
  const big = path.join(comfyDir, 'models', 'checkpoints', 'big.safetensors');
  const fd = fs.openSync(big, 'w'); fs.ftruncateSync(fd, 60 * 1048576); fs.closeSync(fd); // sparse, 60 MB
  fs.writeFileSync(path.join(comfyDir, 'models', 'checkpoints', 'small.safetensors'), 'x');
  fs.writeFileSync(path.join(comfyDir, 'models', 'checkpoints', 'notes.txt'), 'x');
  const config = merge(DEFAULTS, { services: [{ id: 'comfy', project: comfyDir, gpu: { priority: 1, preempt: 'unload', unload: 'comfyui' } }], models: { hfCache: hf } });
  return { root, hf, comfyDir, big, config };
}

test('model library: HF cache entries, big weight files only, last calls', async () => {
  const { hf, big, config } = modelTree();
  const h = scanHf(hf);
  assert.deepEqual(h.map((m) => [m.name, m.bytes]), [['org/tiny', 1024]]);
  const roots = modelRoots(config, {});
  assert.ok(roots.some((r) => r.label === 'comfy'));
  const files = scanFiles(roots.filter((r) => r.label === 'comfy'));
  assert.deepEqual(files.map((f) => [f.name, f.folder, f.path]), [['big.safetensors', 'checkpoints', big]]);
  const last = lastCalls([{ model: 'qwen3:latest', at: '2' }, { model: 'qwen3', at: '1' }]);
  assert.equal(last.get('qwen3'), '2');
  const scan = await scanModels({ config, env: {}, fetchImpl: async () => { throw new Error('no ollama'); } });
  assert.equal(scan.sources.ollama.ok, false);
  assert.ok(scan.items.find((m) => m.source === 'hf') && scan.items.find((m) => m.source === 'file'));
});

test('model library: delete only what the scan listed, inside the model folders', async () => {
  const { big, config } = modelTree();
  const scan = await scanModels({ config, env: {}, fetchImpl: async () => { throw new Error('no ollama'); } });
  assert.equal((await deleteModel(scan, 'file:/etc/passwd', { config })).ok, false);
  const forged = { ...scan, items: [...scan.items, { id: 'file:x', source: 'file', path: path.join(os.tmpdir(), 'elsewhere.bin'), bytes: 1 }] };
  assert.match((await deleteModel(forged, 'file:x', { config })).message, /outside/);
  const r = await deleteModel(scan, `file:${big}`, { config });
  assert.equal(r.ok, true); assert.equal(fs.existsSync(big), false);
  const hfItem = scan.items.find((m) => m.source === 'hf');
  assert.equal((await deleteModel(scan, hfItem.id, { config })).ok, true); assert.equal(fs.existsSync(hfItem.path), false);
  const ol = { items: [{ id: 'ollama:q', source: 'ollama', name: 'q', loaded: true, bytes: 1 }], sources: {} };
  assert.match((await deleteModel(ol, 'ollama:q', { config })).message, /unload it first/);
  let call; const f = async (u, o) => { call = [u, o.method, o.body]; return { ok: true }; };
  ol.items[0].loaded = false;
  assert.equal((await deleteModel(ol, 'ollama:q', { config, fetchImpl: f })).ok, true);
  assert.deepEqual(call, ['http://127.0.0.1:11434/api/delete', 'DELETE', '{"model":"q"}']);
});
