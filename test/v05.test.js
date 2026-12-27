// Tests for 0.5: VRAM history on disk, out-of-memory post-mortems, model fit,
// several GPUs, dependencies and modes, plugins, config backups, first-run setup.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { DEFAULTS, merge, validate, findCycle, saveConfig, loadConfig, refreshOf } from '../src/config.js';
import { backupConfig, listBackups, readBackup, diffConfig, redactConfig, keepSecrets } from '../src/backups.js';
import { UsageLog, usageReport, usageCsv, peakHints, dayKey } from '../src/gpu/usage.js';
import { parseGpuCsv, parseComputeApps, assignDevices } from '../src/collectors/gpu.js';
import { resolveStatus } from '../src/services.js';
import { GpuScheduler } from '../src/gpu/scheduler.js';
import { isOomLine, triedMB, LogTail, adviseOom } from '../src/gpu/oom.js';
import { Measured, sizeOf, fitModel } from '../src/gpu/fit.js';
import { startOrder, stopOrder, dependents, planMode } from '../src/modes.js';
import { Plugins, checkPlugin } from '../src/plugins.js';
import { PRESETS, resolveUnload, unloadService } from '../src/gpu/unload.js';
import { channelTypes, channelFields, createNotifier } from '../src/notify/index.js';
import { metricsText, widgetData } from '../src/server/widgets.js';
import { createServer } from '../src/server/http.js';
import { Hub } from '../src/hub.js';
import { candidatesFromSnapshot } from '../src/discover.js';

const made = []; process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* in use */ } });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-v05-')); made.push(d); return d; };
const quiet = { warn() {}, error() {}, log() {} };
const MIN = 60000;

// ---------- config ----------
function cfgFile(raw) {
  const dir = tmp(); const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify(raw)); return loadConfig(file, {});
}

test('saveConfig: null removes a key, so its default comes back', () => {
  const c = cfgFile({ auth: { token: 't' }, refresh: { tickSec: 20, projectsMin: 9 } });
  assert.equal(refreshOf(c).tickSec, 20);
  saveConfig(c, { refresh: { tickSec: null } });
  assert.equal(refreshOf(c).tickSec, 8); assert.equal(refreshOf(c).projectsMin, 9);
  assert.deepEqual(JSON.parse(fs.readFileSync(c.__file, 'utf8')).refresh, { projectsMin: 9 });
  assert.equal(c.auth.token, 't'); assert.ok(c.__file);
});

test('saveConfig in demo mode changes memory only', () => {
  const c = merge(DEFAULTS, { demo: true, gpu: { enforce: true } });
  saveConfig(c, { gpu: { enforce: false } });
  assert.equal(c.gpu.enforce, false); assert.equal(c.gpu.safetyMB, DEFAULTS.gpu.safetyMB);
});

test('backups: one per change, identical ones skipped, old ones dropped', () => {
  const c = cfgFile({ auth: { token: 't' } });
  saveConfig(c, { ui: { theme: 'graphite' } }); saveConfig(c, { ui: { theme: 'violet' } });
  let l = listBackups(c); assert.equal(l.length, 2);
  assert.ok(l[0].at >= l[1].at);
  assert.equal(readBackup(c, l[1].id).ui, undefined); assert.equal(readBackup(c, l[0].id).ui.theme, 'graphite');
  backupConfig(c); const n = listBackups(c).length; assert.equal(backupConfig(c), null); assert.equal(listBackups(c).length, n);
  for (let i = 0; i < 40; i++) { fs.writeFileSync(c.__file, JSON.stringify({ i })); backupConfig(c, { now: new Date(1.8e12 + i), keep: 30 }); }
  assert.equal(listBackups(c).length, 30);
  assert.equal(readBackup(c, '../../config'), null); assert.equal(readBackup(c, 'x'), null);
});

test('backup diff names what changes and never shows values', () => {
  const a = { auth: { token: 'SECRET1' }, ui: { theme: 'violet' }, services: [{ id: 'a', ports: [1] }, { id: 'b' }] };
  const b = { auth: { token: 'SECRET2' }, services: [{ id: 'a', ports: [2] }, { id: 'c' }], gpu: { safetyMB: 1 } };
  const d = diffConfig(a, b); const m = Object.fromEntries(d.map((x) => [x.path, x.change]));
  assert.deepEqual(m, { 'auth.token': 'changed', gpu: 'added', 'services/a': 'changed', 'services/b': 'removed', 'services/c': 'added', ui: 'removed' });
  assert.ok(!JSON.stringify(d).includes('SECRET'));
  assert.deepEqual(diffConfig(a, a), []);
});

test('export hides every secret; import keeps this machine\'s own', () => {
  const cur = { auth: { token: 'LOGIN', readToken: 'READ' }, server: { port: 8800 }, peers: [{ name: 'nas', url: 'https://nas', token: 'PEER' }],
    notify: { channels: [{ type: 'discord', url: 'https://discord/api/HOOK' }, { type: 'ntfy', topic: 'x', token: 'NTFY' }, { type: 'telegram', botToken: 'BOT', chatId: '1' }] },
    services: [{ id: 'a', auth: 'SVC', url: 'http://127.0.0.1:1', startup: { type: 'none' } }] };
  const out = redactConfig(cur); const text = JSON.stringify(out);
  for (const s of ['LOGIN', 'READ', 'PEER', 'HOOK', 'NTFY', 'BOT', 'SVC']) assert.ok(!text.includes(s), s);
  assert.equal(out.services[0].url, 'http://127.0.0.1:1'); // an ordinary address stays
  const back = keepSecrets({ ...out, auth: { token: 'EVIL' }, server: { port: 1 } }, cur);
  assert.deepEqual(back.auth, cur.auth); assert.deepEqual(back.server, cur.server);
  assert.equal(back.peers[0].token, 'PEER'); assert.equal(back.notify.channels[0].url, 'https://discord/api/HOOK'); assert.equal(back.notify.channels[2].botToken, 'BOT');
  assert.equal(back.services[0].auth, 'SVC');
});

test('validate: dependency circles, unknown ids, modes, GPU numbers', () => {
  const v = (over) => validate(merge(DEFAULTS, over)).join('; ');
  assert.deepEqual(findCycle([{ id: 'a', dependsOn: ['b'] }, { id: 'b', dependsOn: ['c'] }, { id: 'c', dependsOn: ['a'] }]), ['a', 'b', 'c', 'a']);
  assert.equal(findCycle([{ id: 'a', dependsOn: ['b', 'c'] }, { id: 'b', dependsOn: ['c'] }, { id: 'c' }]), null);
  assert.match(v({ services: [{ id: 'a', dependsOn: ['a'] }] }), /circle: a → a/);
  assert.match(v({ services: [{ id: 'a', dependsOn: ['zz'] }] }), /unknown service "zz"/);
  assert.match(v({ services: [{ id: 'a', gpu: { priority: 1, device: 'first' } }] }), /gpu\.device/);
  assert.equal(v({ services: [{ id: 'a', gpu: { priority: 1, device: 'auto' } }, { id: 'b', gpu: { priority: 1, device: 1 } }] }), '');
  assert.match(v({ services: [{ id: 'a' }], modes: [{ id: 'm', start: ['a'], stop: ['a'] }] }), /both started and stopped/);
  assert.match(v({ modes: [{ id: 'm', stop: ['nope'] }, { id: 'm' }] }), /unknown service "nope".*duplicate mode/);
});

// ---------- history ----------
test('usage log: minute averages and peaks, survives a restart, drops old days', () => {
  const dir = tmp(); const t0 = new Date(2026, 11, 1, 10, 0, 0).getTime();
  const log = new UsageLog({ stateDir: dir, keepDays: 3 });
  for (let i = 0; i < 6; i++) log.add({ t: t0 + i * 10000, used: 1000 + i * 100, total: 8000, util: i * 10, owners: { a: 500 + i * 100 } });
  log.add({ t: t0 + MIN, used: 7000, total: 8000, util: 90, owners: { a: 6000 } });
  let r = log.read(t0, t0 + 2 * MIN);
  assert.equal(r.length, 2); assert.deepEqual({ u: r[0].u, p: r[0].p, x: r[0].x, a: r[0].o.a, q: r[0].q.a }, { u: 1250, p: 1500, x: 25, a: 750, q: 1000 });
  log.flush();
  const again = new UsageLog({ stateDir: dir, keepDays: 3 }); // restarted in the same minute
  again.add({ t: t0 + MIN + 30000, used: 5000, total: 8000, owners: { a: 100, b: 9 } }); again.flush();
  r = again.read(t0, t0 + 2 * MIN); assert.equal(r.length, 2); assert.equal(r[1].p, 7000); assert.equal(r[1].q.a, 6000);
  // a line cut short by a power loss is skipped
  fs.appendFileSync(path.join(dir, 'vram', `${dayKey(t0)}.jsonl`), '{"t":17');
  assert.equal(again.read(t0, t0 + 2 * MIN).length, 2);
  const later = new UsageLog({ stateDir: dir, keepDays: 3 }); later.add({ t: t0 + 5 * 86400000, used: 1, total: 2 }); later.flush();
  assert.deepEqual(later.files(), [`${dayKey(t0 + 5 * 86400000)}.jsonl`]);
});

test('usage report: who, when, peak, gaps, CSV', () => {
  const t0 = new Date(2026, 11, 7, 9, 0, 0).getTime(); // a Monday
  const rows = [];
  for (let i = 0; i < 120; i++) rows.push({ t: t0 + i * MIN, i: 0, u: 4096, p: 4100, n: 8192, x: 50, o: { a: 3072, b: 1024 }, q: { a: 3100 } });
  rows.push({ t: t0 + 600 * MIN, i: 0, u: 8000, p: 8100, n: 8192, x: null, o: { a: 8000 }, q: { a: 8050 } });
  const r = usageReport(rows, { from: t0, to: t0 + 1440 * MIN });
  assert.equal(r.minutes, 121); assert.equal(r.coveragePct, 8);
  assert.equal(r.owners[0].id, 'a'); assert.equal(r.owners[0].gbHours, 6.1); assert.equal(r.owners[0].peakMB, 8050); assert.equal(r.owners[1].activeHours, 2);
  assert.equal(r.peak.mb, 8100); assert.equal(r.nearlyFullMin, 1);
  assert.equal(r.heat[1][9], 50); assert.equal(r.heat[1][12], null); assert.deepEqual([r.busiest.day, r.busiest.hour], [1, 9], 'one minute at 100% is not a busy hour'); assert.equal(usageReport(rows.slice(-1), {}).busiest.hour, 19);
  assert.ok(r.series.some((s, i) => i && s.t - r.series[i - 1].t > r.stepMs * 1.5), 'the pause shows as a gap');
  assert.equal(usageReport([], { from: 1, to: 2 }).minutes, 0);
  const csv = usageCsv(rows).split('\n'); assert.equal(csv[0], 'time,gpu,used_mb,peak_mb,total_mb,util_pct,a,b'); assert.ok(csv[1].endsWith(',50,3072,1024')); assert.ok(csv[121].endsWith(',,8000,0'));
});

test('peak hints: configured far below what was seen', () => {
  const rows = [{ t: 1000, q: { a: 7731, b: 2000, c: 500 } }, { t: 2000, q: { a: 900 } }];
  const h = peakHints(rows, [svc('a', 50, 1500), svc('b', 50, 2000), svc('d', 1, 1), { id: 'c' }]);
  assert.equal(h.length, 1); assert.deepEqual([h[0].id, h[0].setMB, h[0].seenMB, h[0].suggestMB], ['a', 1500, 7731, 8000]);
});

// ---------- several GPUs ----------
test('nvidia-smi: index and uuid, per-process rows on two GPUs', () => {
  const g = parseGpuCsv('NVIDIA RTX 4090, 24564, 100, 3, 41, 21.5, 450.0, 0, GPU-aa\nNVIDIA RTX 3060, 12288, 50, 0, 30, [N/A], 170.0, 1, GPU-bb\n');
  assert.deepEqual(g.map((x) => [x.index, x.uuid, x.powerW]), [[0, 'GPU-aa', 21.5], [1, 'GPU-bb', null]]);
  const apps = parseComputeApps('10, /usr/bin/python, 4000, GPU-aa\n10, /usr/bin/python, 1000, GPU-bb\n11, C:\\odd, name.exe, [N/A], GPU-bb\n', g);
  assert.deepEqual(apps[0], { pid: 10, name: '/usr/bin/python', dedicatedMB: 5000, gpus: [0, 1], byGpu: { 0: 4000, 1: 1000 } });
  assert.equal(apps[1].name, 'C:\\odd, name.exe'); assert.equal(apps[1].dedicatedMB, null); assert.deepEqual(apps[1].gpus, [1]);
  // the older three-column output still parses
  assert.equal(parseComputeApps('7, x, 12')[0].dedicatedMB, 12);
});

test('Windows: adapters are matched to GPUs by the processes on them, then by size', () => {
  const gpus = [{ index: 0, usedMB: 5000 }, { index: 1, usedMB: 5100 }];
  const procs = [{ pid: 1, dedicatedMB: 4900, byLuid: { L2: 4900 } }, { pid: 2, dedicatedMB: 5000, byLuid: { L1: 5000 } }, { pid: 3, dedicatedMB: 10, byLuid: { L1: 4, L2: 6 } }];
  const out = assignDevices(procs, gpus, [{ pid: 1, gpus: [0] }]);
  assert.deepEqual(out.map((p) => p.byGpu), [{ 0: 4900 }, { 1: 5000 }, { 0: 6, 1: 4 }]);
  // no hints: closest totals
  assert.deepEqual(assignDevices([{ pid: 1, byLuid: { A: 9000 } }, { pid: 2, byLuid: { B: 300 } }], [{ index: 0, usedMB: 350 }, { index: 1, usedMB: 9100 }]).map((p) => p.byGpu), [{ 1: 9000 }, { 0: 300 }]);
  const plain = [{ pid: 1, dedicatedMB: 5, byLuid: { A: 5 } }]; assert.equal(assignDevices(plain, [gpus[0]]), plain); // one GPU, one adapter: untouched
  const st = resolveStatus([{ id: 's', ports: [80] }], { processes: [{ pid: 1, ppid: 0, name: 'x' }, { pid: 9, ppid: 0, name: 'game' }], listen: [{ port: 80, pid: 1 }], gpuProcesses: [out[0], { pid: 9, dedicatedMB: 70, byGpu: { 1: 70 } }] });
  assert.deepEqual(st.services.s.vramByGpu, { 0: 4900 }); assert.deepEqual(st.unclaimedByGpu, { 1: 70 });
});

test('Windows laptop: built-in graphics is left out, and an impossible number never exceeds the card', () => {
  const card = { index: 0, usedMB: 1905, totalMB: 8188 }; const proc = (pid, name) => ({ pid, ppid: 0, name }); const processes = [proc(1, 'dwm.exe'), proc(2, 'chrome.exe'), proc(3, 'explorer.exe'), proc(4, 'node.exe')];
  const see = (gpuProcesses, apps = [], services = []) => { const procs = assignDevices(gpuProcesses, [card], apps); const r = resolveStatus(services, { processes, listen: [{ port: 80, pid: 4 }], gpuProcesses: procs }, {}, [card]); return { other: r.unclaimedVramMB, by: Object.fromEntries(r.otherGpuProcesses.map((p) => [p.name, p.dedicatedMB])), r }; };
  // the runaway number sits on the built-in adapter
  assert.deepEqual(see([{ pid: 1, dedicatedMB: 13329, byLuid: { igpu: 13029, card: 300 } }, { pid: 2, dedicatedMB: 1287, byLuid: { igpu: 87, card: 1200 } }], [{ pid: 1, gpus: [0] }, { pid: 2, gpus: [0] }]).by, { 'chrome.exe': 1200, 'dwm.exe': 300 });
  assert.equal(see([{ pid: 1, dedicatedMB: 13029, byLuid: { igpu: 13029 } }, { pid: 2, dedicatedMB: 1700, byLuid: { card: 1700 } }]).other, 1700, 'without a hint from the driver');
  // or on the card itself: the desktop gets what is left
  assert.deepEqual(see([{ pid: 1, dedicatedMB: 13329, byLuid: { card: 13329 } }, { pid: 2, dedicatedMB: 687, byLuid: { card: 687 } }, { pid: 3, dedicatedMB: 402, byLuid: { card: 402, igpu: 0 } }]).by, { 'dwm.exe': 816, 'chrome.exe': 687, 'explorer.exe': 402 });
  // what a service holds is never cut; the rest shares what remains
  const s = see([{ pid: 4, dedicatedMB: 1500, byLuid: { card: 1500 } }, { pid: 2, dedicatedMB: 600, byLuid: { card: 600 } }, { pid: 3, dedicatedMB: 210, byLuid: { card: 210 } }], [], [{ id: 'web', ports: [80] }]); assert.equal(s.r.services.web.vramMB, 1500); assert.equal(s.other, 405);
  // two cards: each by its own use
  const two = resolveStatus([], { processes, listen: [], gpuProcesses: [{ pid: 1, dedicatedMB: 9100, byGpu: { 0: 9000, 1: 100 } }, { pid: 2, dedicatedMB: 500, byGpu: { 0: 500 } }] }, {}, [{ index: 0, usedMB: 1000 }, { index: 1, usedMB: 400 }]); assert.deepEqual(two.unclaimedByGpu, { 0: 1000, 1: 100 }); assert.equal(two.unclaimedVramMB, 1100);
});

const svc = (id, priority, peakMB, extra = {}) => ({ id, name: id, gpu: { priority, peakMB, preempt: 'unload', unload: 'comfyui', ...extra } });
function sched(over = {}, exec = {}) {
  const calls = []; const clock = { t: Date.parse('2026-12-01T10:00:00Z') };
  const s = new GpuScheduler({ config: { gpu: { enforce: true, safetyMB: 500, restoreAfterSec: 60, defaultLeasePriority: 30, ...over } }, now: () => new Date(clock.t),
    executors: { unload: async (x) => { calls.push(`unload ${x.id}`); return { ok: true }; }, stopService: async (x) => { calls.push(`stop ${x.id}`); return { ok: true }; }, startService: async (x) => { calls.push(`start ${x.id}`); return { ok: true }; }, unloadOllama: async () => ({ ok: true }), isBusy: async () => false, ...exec } });
  return { s, calls, clock };
}
const two = (a, b) => [{ index: 0, name: 'A', totalMB: 24000, usedMB: a, utilPct: 0 }, { index: 1, name: 'B', totalMB: 12000, usedMB: b, utilPct: 0 }];

test('scheduler: a need on one GPU never unloads work on the other', async () => {
  const { s, calls } = sched(); const services = [svc('big', 100, 10000, { device: 1, preempt: 'none' }), svc('on0', 10, 9000), svc('on1', 10, 9000)];
  const gpus = two(20000, 9000); const statuses = { big: { up: true, vramMB: 0, vramByGpu: {} }, on0: { up: true, vramMB: 19000, vramByGpu: { 0: 19000 } }, on1: { up: true, vramMB: 8500, vramByGpu: { 1: 8500 } } };
  const r = await s.tick({ gpu: gpus[0], gpus, services, statuses, activeWindows: [{ for: 'big', start: '10:00', end: '12:00' }], probes: {} });
  assert.deepEqual(calls, ['unload on1']);
  assert.equal(r.gpu, 0); assert.equal(r.deficit < 0, true); assert.equal(r.devices.length, 2); assert.ok(r.devices[1].deficit > 0); assert.equal(r.demands[0].gpu, 1);
});

test('scheduler: one GPU behaves exactly as before (no devices list, index optional)', async () => {
  const { s, calls } = sched(); const services = [svc('hi', 100, 6000, { preempt: 'none' }), svc('lo', 10, 4000)];
  const r = await s.tick({ gpu: { totalMB: 8000, usedMB: 5000 }, services, statuses: { hi: { up: true, vramMB: 0 }, lo: { up: true, vramMB: 4500 } }, activeWindows: [{ for: 'hi', start: '1', end: '2' }], probes: {} });
  assert.deepEqual(calls, ['unload lo']); assert.equal(r.devices, undefined); assert.equal(r.totalMB, 8000);
});

test('leases: "auto" takes the GPU with room, never the integrated one; the default stays put', async () => {
  const { s } = sched(); const gpus = [...two(23000, 1000), { index: 2, name: 'iGPU', vendor: 'intel', totalMB: 64000, usedMB: 0 }];
  const ctx = { gpu: gpus[0], gpus, services: [], statuses: {} };
  const auto = await s.requestLease({ client: 'c', mb: 8000, gpu: 'auto' }, ctx); assert.equal(auto.decision, 'grant'); assert.equal(auto.lease.gpu, 1);
  assert.equal((await s.requestLease({ client: 'c', mb: 8000 }, ctx)).decision, 'wait');
  // the first lease is still loading, so its memory is spoken for
  assert.equal((await s.requestLease({ client: 'd', mb: 8000, gpu: 1 }, ctx)).decision, 'wait');
  const none = await s.requestLease({ client: 'c', mb: 1, gpu: 7 }, ctx); assert.equal(none.decision, 'wait'); assert.match(none.reason, /no GPU 7/);
});

test('leases: "auto" prefers unloading the least; excluded GPUs are never used', async () => {
  const services = [svc('x', 10, 9000), svc('y', 10, 3000)];
  const statuses = { x: { up: true, vramMB: 20000, vramByGpu: { 0: 20000 } }, y: { up: true, vramMB: 11000, vramByGpu: { 1: 11000 } } };
  const gpus = two(23000, 11500); const ctx = { gpu: gpus[0], gpus, services, statuses };
  const a = sched(); const r = await a.s.requestLease({ client: 'c', mb: 6000, gpu: 'auto' }, ctx); assert.equal(r.lease.gpu, 1); assert.deepEqual(a.calls, ['unload y']);
  const b = sched({ exclude: [1] }); const q = await b.s.requestLease({ client: 'c', mb: 6000, gpu: 'auto' }, ctx); assert.equal(q.lease.gpu, 0); assert.deepEqual(b.calls, ['unload x']);
});

test('several GPUs: idle unloading and restoring look at the service\'s own GPU', async () => {
  const { s, calls, clock } = sched(); const services = [svc('comfy', 10, 4000, { device: 1, idleUnloadMin: 1 })];
  const statuses = { comfy: { up: true, vramMB: 5000, vramByGpu: { 1: 5000 } } }; const gpus = two(1000, 6000); gpus[0].utilPct = 99; // busy, but not ours
  const tick = () => s.tick({ gpu: gpus[0], gpus, services, statuses, activeWindows: [], probes: {} });
  await tick(); clock.t += 61000; await tick(); assert.deepEqual(calls, ['unload comfy']);
  s.preempted.set('comfy', { at: new Date(clock.t).toISOString() }); statuses.comfy = { up: false, vramMB: 0 }; clock.t += 120000;
  gpus[1].usedMB = 11500; await tick(); assert.ok(!calls.includes('start comfy'), 'its GPU is full');
  gpus[1].usedMB = 100; await tick(); assert.ok(calls.includes('start comfy'));
});

test('admission: checks the GPU the service would use', async () => {
  const { s } = sched(); const services = [svc('top', 100, 11000, { device: 1, preempt: 'none' }), svc('new', 10, 8000, { device: 1 }), svc('free', 10, 8000, { device: 'auto' })];
  const gpus = two(1000, 9000); const st = {};
  await s.tick({ gpu: gpus[0], gpus, services, statuses: st, activeWindows: [{ for: 'top', start: '', end: '' }], probes: {} });
  assert.equal(s.admission(services[1], gpus[0], st, gpus).ok, false);
  assert.deepEqual([s.admission(services[2], gpus[0], st, gpus).ok, s.admission(services[2], gpus[0], st, gpus).gpu], [true, 0]);
});

// ---------- out of memory ----------
test('OOM lines: the real ones match, look-alikes do not', () => {
  for (const l of ['torch.cuda.OutOfMemoryError: CUDA out of memory. Tried to allocate 2.50 GiB', 'torch.OutOfMemoryError: CUDA out of memory.', 'RuntimeError: CUDA error: out of memory', 'ggml_backend_cuda_buffer_type_alloc_buffer: failed to allocate CUDA0 buffer of size 4831838208',
    'llama_model_load: error loading model: unable to allocate CUDA0 buffer', 'jaxlib.xla_extension.XlaRuntimeError: RESOURCE_EXHAUSTED: Out of memory while trying to allocate 2147483648 bytes.', 'HIP out of memory. Tried to allocate 20.00 MiB', 'MPS backend out of memory', 'CUBLAS_STATUS_ALLOC_FAILED']) assert.ok(isOomLine(l), l);
  for (const l of ['java.lang.OutOfMemoryError: Java heap space', 'GET /out-of-memory 200', 'JavaScript heap out of memory', 'model uses 8 GB of VRAM', 'memory: 12% used', 'Out of memory: Killed process 1234 (node)']) assert.ok(!isOomLine(l), l);
  assert.equal(triedMB('Tried to allocate 2.50 GiB. GPU 0 has'), 2560); assert.equal(triedMB('Tried to allocate 20.00 MiB'), 20); assert.equal(triedMB('failed to allocate CUDA0 buffer of size 4831838208'), 4608); assert.equal(triedMB('nope'), null);
});

test('log following: only new lines, half lines wait, rotation, UTF-16', () => {
  const f = path.join(tmp(), 'a.log'); fs.writeFileSync(f, 'old CUDA out of memory\n'); const t = new LogTail();
  assert.deepEqual(t.read(f), []); assert.deepEqual(t.read(f), []);
  fs.appendFileSync(f, 'one\ntw'); assert.deepEqual(t.read(f), ['one']);
  fs.appendFileSync(f, 'o\r\nthree\n'); assert.deepEqual(t.read(f), ['two', 'three']);
  fs.writeFileSync(f, 'new file\n'); assert.deepEqual(t.read(f), ['new file']);
  assert.deepEqual(t.read(path.join(tmp(), 'missing.log')), []);
  const w = path.join(tmp(), 'w.log'); fs.writeFileSync(w, Buffer.from('\ufeffstart\r\n', 'utf16le')); const u = new LogTail(); u.read(w);
  fs.appendFileSync(w, Buffer.from('錯誤 CUDA out of memory\r\nhal', 'utf16le')); assert.deepEqual(u.read(w), ['錯誤 CUDA out of memory']);
  fs.appendFileSync(w, Buffer.from('f\r\n', 'utf16le')); assert.deepEqual(u.read(w), ['half']);
  // a flood is cut to the newest part rather than read whole
  const big = new LogTail({ maxBytes: 100 }); const b = path.join(tmp(), 'b.log'); fs.writeFileSync(b, ''); big.read(b); fs.writeFileSync(b, `${'x'.repeat(50)}\n`.repeat(20) + 'last\n'); assert.equal(big.read(b).at(-1), 'last');
});

test('OOM advice: each cause gets its own suggestion', () => {
  const services = [svc('me', 50, 4000), svc('low', 10, 1000), svc('fixed', 10, 1000, { preempt: 'none' }), svc('boss', 90, 1000)];
  const codes = (o) => adviseOom({ services, totalMB: 12000, safetyMB: 600, ...o }).map((a) => a.code);
  assert.deepEqual(codes({ service: services[0], holders: { me: 5000, low: 3000 }, tried: 1000 }), ['peak-too-low', 'could-unload', 'did-not-ask']);
  assert.deepEqual(codes({ service: services[0], holders: { me: 1000, fixed: 5000, boss: 4000 }, tried: 500, asked: true }), ['cannot-unload', 'held-above']);
  assert.ok(codes({ service: services[0], holders: { me: 9000 }, tried: 8000 }).includes('too-big'));
  assert.deepEqual(codes({ service: { id: 'plain' }, holders: { plain: 3000, _other: 2000 } }), ['not-managed', 'other-programs']);
  assert.deepEqual(codes({ service: services[0], holders: { me: 10 }, asked: true }), ['unknown']);
  assert.deepEqual(codes({ service: null, holders: { low: 3000, boss: 4000 } }), ['held-above', 'could-unload', 'did-not-ask']); // a script nobody registered
  const p = adviseOom({ service: services[0], services, holders: { me: 5000 }, totalMB: 12000, tried: 1000 })[0]; assert.deepEqual([p.from, p.to, p.apply], [4000, 6600, true]);
});

// ---------- model fit ----------
test('measured sizes: only one fully loaded, settled model counts', () => {
  const m = new Measured(); const one = [{ name: 'q:8b', vramMB: 5000, sizeMB: 5000 }];
  assert.equal(m.observe(one, 5600), null); assert.equal(m.observe(one, 5610).mb, 5610); assert.ok(m.dirty);
  assert.equal(m.get('q:8b').mb, 5610);
  m.observe(one, 5630); assert.equal(m.get('q:8b').mb, 5610); // jitter
  m.observe(one, 9000); assert.equal(m.get('q:8b').mb, 5610); // still loading something
  const n = new Measured(); const half = [{ name: 'big', vramMB: 5000, sizeMB: 9000 }];
  n.observe(half, 5600); assert.equal(n.observe(half, 5600), null); // partly on the CPU
  n.observe([...one, ...one], 9000); assert.equal(n.observe([...one, ...one], 9000), null);
  assert.equal(new Measured({ x: { mb: 1 } }).get('x:latest').mb, 1);
});

test('fit: every verdict, and estimates corrected by measurements', () => {
  const GB = 2 ** 30; const { s } = sched(); const measured = new Measured({ seen: { mb: 6000 } });
  const services = [svc('low', 10, 4000), svc('boss', 90, 4000), { ...svc('ol', 40, 9000), gpu: { priority: 40, peakMB: 9000, preempt: 'ollama-unload' } }];
  const ctx = (used, st) => ({ gpu: { index: 0, totalMB: 12000, usedMB: used }, services, statuses: st });
  const fit = (m, c, owner = 'ol') => fitModel(m, { scheduler: s, ctx: c, measured, factor: 1, owner });
  const m = { source: 'ollama', name: 'seen', bytes: 4 * GB };
  assert.equal(fit({ ...m, loaded: true, vramMB: 6000 }, ctx(6000, {})).verdict, 'loaded');
  assert.deepEqual([fit(m, ctx(1000, {})).verdict, fit(m, ctx(1000, {})).how, fit(m, ctx(1000, {})).mb], ['now', 'measured', 6000]);
  assert.deepEqual(fit(m, ctx(9000, { low: { vramMB: 8000 } })).evict, ['low']);
  const w = fit(m, ctx(9000, { boss: { vramMB: 8000 } })); assert.equal(w.verdict, 'wait'); assert.equal(w.shortMB, 3500);
  assert.equal(fit({ source: 'ollama', name: 'huge', bytes: 40 * GB }, ctx(0, {})).verdict, 'partly');
  assert.equal(fit({ source: 'file', name: 'huge.safetensors', bytes: 40 * GB }, ctx(0, {}), null).verdict, 'too-big');
  assert.equal(fit({ source: 'file', folder: 'loras', name: 'x.safetensors', bytes: GB }, ctx(0, {})), null);
  for (const name of ['model-00001-of-00002.safetensors', 'vision_model.onnx']) assert.equal(fit({ source: 'file', name, bytes: GB }, ctx(0, {})), null, name);
  assert.equal(fitModel(m, { scheduler: s, ctx: { services: [], statuses: {} }, measured }), null); // no GPU
  const items = [{ source: 'ollama', name: 'seen', bytes: 4 * GB }]; const f = measured.factor(items); assert.ok(f > 1.1 && f < 1.3, String(f));
  assert.equal(sizeOf({ source: 'ollama', name: 'other', bytes: 4 * GB }, measured, f).mb, 6000); assert.equal(new Measured().factor(items), 1);
});

// ---------- dependencies and modes ----------
const G = [{ id: 'db' }, { id: 'api', dependsOn: ['db'] }, { id: 'web', dependsOn: ['api'] }, { id: 'gpu', gpu: { priority: 1 } }, { id: 'me', self: true }];
test('start and stop order, dependents, mode plans', () => {
  assert.deepEqual(startOrder(['web'], G), ['db', 'api', 'web']); assert.deepEqual(stopOrder(['db', 'web', 'api'], G), ['web', 'api', 'db']);
  assert.deepEqual(dependents('db', G), ['api', 'web']); assert.deepEqual(startOrder(['a'], [{ id: 'a', dependsOn: ['b'] }, { id: 'b', dependsOn: ['a'] }]).length, 2);
  const p = planMode({ unload: ['gpu'], stop: ['me'], start: ['web', 'me'], holdFor: 'gpu' }, G, { db: { up: true }, gpu: { up: true } });
  assert.deepEqual(p.steps.map((s) => `${s.op} ${s.id}`), ['unload gpu', 'start api', 'start web', 'hold gpu']); assert.equal(p.steps.at(-1).min, 120);
  assert.deepEqual(planMode({ stop: ['db'] }, G, { db: { up: true }, api: { up: true } }).broken, ['api']);
  // something the mode itself needs is not stopped first
  assert.deepEqual(planMode({ stop: ['db'], start: ['api'] }, G, { db: { up: true } }).steps.map((s) => s.op + s.id), ['startapi']);
});

function fakeHub(raw = {}) {
  const config = cfgFile({ auth: { token: 't' }, services: [
    { id: 'db', name: 'DB', startup: { type: 'none' } }, { id: 'api', name: 'API', dependsOn: ['db'] }, { id: 'web', name: 'Web', dependsOn: ['api'] },
    { id: 'comfy', name: 'Comfy', gpu: { priority: 20, peakMB: 5000, preempt: 'unload', unload: 'comfyui' } }, { id: 'tr', name: 'Tr', gpu: { priority: 90, peakMB: 7000, preempt: 'none' }, stopAlso: ['x.exe'], self: false },
  ], modes: [{ id: 'class', name: 'Class', unload: ['comfy'], stop: ['web'], start: ['tr'], holdFor: 'tr', holdMin: 60 }], ...raw });
  const hub = new Hub(config, { logger: quiet }); const up = new Set(); const calls = []; const fail = new Set(); hub.pollMs = 1;
  const sync = () => { hub.state.statuses = Object.fromEntries(hub.services.map((s) => [s.id, { up: up.has(s.id), ports: [], vramMB: 0 }])); };
  hub.state.gpu = { index: 0, totalMB: 12000, usedMB: 1000 }; hub.state.gpus = [hub.state.gpu];
  hub.tick = async () => sync(); hub.isUpNow = async (s) => up.has(s.id);
  const act = (name, on) => async (s) => { calls.push(`${name} ${s.id}`); if (fail.has(s.id)) return { ok: false, message: 'boom' }; if (on != null) up[on ? 'add' : 'delete'](s.id); sync(); return { ok: true, message: 'ok' }; };
  hub.scheduler.exec = { startService: act('start', true), stopService: act('stop', false), unload: act('unload'), unloadOllama: act('unload'), isBusy: async () => false };
  sync(); return { hub, up, calls, fail, sync, config };
}

test('starting a service starts what it needs first; stopping one others need asks', async () => {
  const { hub, up, calls, fail, sync } = fakeHub();
  assert.equal((await hub.act('web', 'start')).ok, true); assert.deepEqual(calls, ['start db', 'start api', 'start web']);
  const no = await hub.act('db', 'stop'); assert.equal(no.blocked, true); assert.match(no.message, /API, Web needs DB/); assert.ok(up.has('db'));
  assert.equal((await hub.act('db', 'stop', { force: true })).ok, true); assert.ok(!up.has('db'));
  up.clear(); calls.length = 0; fail.add('db'); sync(); const bad = await hub.act('web', 'start'); assert.equal(bad.ok, false); assert.match(bad.message, /DB: boom/); assert.deepEqual(calls, ['start db']);
  // started, but never answers
  fail.clear(); { let go; const held = new Promise((ok) => { go = ok; }); const was = hub.doAct.bind(hub); hub.doAct = async (...a) => { await held; return was(...a); }; const first = hub.act('db', 'start'); assert.equal(hub.state.acting.db, 'start'); const second = await hub.act('db', 'stop'); assert.equal(second.busy, true); assert.equal(second.doing, 'start'); go(); assert.equal((await first).ok, true); assert.deepEqual(hub.state.acting, {}); hub.doAct = was; up.delete('db'); sync(); }
  hub.isUpNow = async () => false; hub.service('db').startTimeoutSec = 0.01; assert.match((await hub.act('api', 'start')).message, /did not come up/);
});

test('modes: steps in order, VRAM held, ended with everything put back', async () => {
  const { hub, up, calls } = fakeHub(); for (const x of ['db', 'api', 'web', 'comfy']) up.add(x); await hub.tick();
  assert.equal(hub.startMode('class').ok, true); assert.equal(hub.startMode('class').blocked, true); await hub.modeRun;
  assert.deepEqual(calls, ['unload comfy', 'stop web', 'start tr']);
  assert.deepEqual(hub.mode.steps.map((s) => s.status), ['done', 'done', 'done', 'done']); assert.deepEqual(hub.mode.stopped, ['web']);
  const l = [...hub.scheduler.leases.values()][0]; assert.equal(l.owner, 'tr'); assert.equal(l.mb, 7000);
  assert.ok(hub.userStopped.has('web'), 'the watchdog must not call this a crash');
  // survives a restart of LocalDeck: the hold is taken again
  const again = new Hub(hub.config, { logger: quiet }); again.state.gpu = hub.state.gpu; again.state.gpus = hub.state.gpus; again.state.statuses = hub.state.statuses; assert.equal(again.mode.name, 'Class'); await again.resumeHold(); assert.equal(again.scheduler.leases.size, 1);
  calls.length = 0; assert.equal((await hub.endMode()).ok, true); assert.deepEqual(calls, ['start web']); assert.equal(hub.mode, null); assert.equal(hub.scheduler.leases.size, 0);
  assert.equal((await hub.endMode()).ok, false); assert.equal(hub.startMode('nope').ok, false);
});

test('modes: a failed start skips what needs it; a busy program is left alone', async () => {
  const { hub, up, calls, fail } = fakeHub({ modes: [{ id: 'm', name: 'M', unload: ['comfy'], start: ['web'] }] }); up.add('comfy'); await hub.tick(); fail.add('api'); hub.scheduler.exec.isBusy = async () => true;
  hub.startMode('m'); await hub.modeRun;
  assert.deepEqual(hub.mode.steps.map((s) => `${s.id} ${s.status}`), ['comfy skipped', 'db done', 'api failed', 'web skipped']); assert.deepEqual(calls, ['start db', 'start api']); assert.equal(hub.mode.running, false);
});

test('a mode cut off by a restart is marked, not stuck', async () => {
  const { hub, config } = fakeHub(); hub.mode = { id: 'class', name: 'Class', running: true, steps: [{ op: 'stop', id: 'web', status: 'done' }, { op: 'start', id: 'tr', status: 'running' }], stopped: ['web'] }; hub.saveJson('mode.json', hub.mode);
  const h = new Hub(config, { logger: quiet }); assert.equal(h.mode.running, false); assert.deepEqual(h.mode.steps.map((s) => s.status), ['done', 'skipped']);
});

test('editing services: hidden fields survive, renames and removals follow through', () => {
  const { hub } = fakeHub({ gpu: { windows: [{ for: 'tr', days: ['mon'], start: '09:00', end: '10:00' }] } });
  assert.equal(hub.updateService('tr', { id: 'talk', name: 'T', gpu: { priority: 90, peakMB: 1, preempt: 'none' } }).ok, true);
  assert.deepEqual(hub.service('talk').stopAlso, ['x.exe']); assert.deepEqual(hub.config.modes[0].start, ['talk']); assert.equal(hub.config.modes[0].holdFor, 'talk'); assert.equal(hub.config.gpu.windows[0].for, 'talk');
  hub.updateService('api', { ...hub.service('api'), id: 'api2' }); assert.deepEqual(hub.service('web').dependsOn, ['api2']);
  assert.equal(hub.removeService('talk').ok, true); assert.equal(hub.config.modes[0].holdFor, undefined); assert.deepEqual(hub.config.modes[0].start, []); assert.deepEqual(hub.config.gpu.windows, []);
  hub.removeService('api2'); assert.deepEqual(hub.service('web').dependsOn, []);
  const raw = JSON.parse(fs.readFileSync(hub.config.__file, 'utf8')); assert.equal(raw.gpu.safetyMB, undefined, 'defaults are not written into the user\'s file');
  assert.deepEqual(validate(hub.config), []);
});

test('OOM end to end: found in a log, explained, alerted once, fixed with one click', () => {
  const log = path.join(tmp(), 'c.log'); fs.writeFileSync(log, '');
  const { hub } = fakeHub(); hub.service('comfy').log = log; const now = new Date(); hub.tail.read(log);
  hub.histories[0] = [{ t: now.getTime() - 20000, used: 11800, total: 12000, owners: { comfy: 6000, tr: 5000 } }, { t: now.getTime() - 1000, used: 900, total: 12000, owners: {} }];
  fs.appendFileSync(log, 'Traceback\ntorch.OutOfMemoryError: CUDA out of memory.\nCUDA out of memory. Tried to allocate 1024.00 MiB\n');
  hub.watchOom({}, hub.state.gpus, now); hub.watchOom({}, hub.state.gpus, now);
  assert.equal(hub.ooms.length, 1); const o = hub.ooms[0]; assert.equal(o.triedMB, 1024); assert.equal(o.usedMB, 11800); assert.deepEqual(o.advice.map((a) => a.code), ['peak-too-low', 'held-above']);
  fs.appendFileSync(log, 'CUDA out of memory\n'); hub.watchOom({}, hub.state.gpus, new Date(now.getTime() + 5000)); assert.equal(hub.ooms[0].count, 2);
  assert.equal(hub.oomAlerts(now)[0].key, 'oom-comfy'); assert.equal(hub.oomAlerts(new Date(now.getTime() + 3600000)).length, 0);
  const sent = []; hub.alerts.onChange = (a) => sent.push(a.state); hub.alerts.update(hub.oomAlerts(now), now); hub.alerts.update([], now); assert.deepEqual(sent, ['fired'], 'no "resolved" message for an event');
  assert.equal(hub.applyOomFix(o.id).ok, true); assert.equal(hub.service('comfy').gpu.peakMB, 7800); assert.equal(hub.service('comfy').gpu.unload, 'comfyui'); assert.equal(hub.applyOomFix('nope').ok, false);
  assert.equal(new Hub(hub.config, { logger: quiet }).ooms.length, 1);
});

test('history: per GPU, and the last hour returns after a restart', () => {
  const { hub, config } = fakeHub(); const now = new Date(); const gpus = two(3000, 2000);
  hub.recordUsage({ gpus, primary: gpus[0], statuses: { comfy: { vramMB: 2500, vramByGpu: { 0: 500, 1: 2000 } } }, unclaimedVramMB: 9, unclaimedByGpu: { 0: 9 }, now });
  assert.deepEqual(hub.histories[0][0].owners, { comfy: 500, _other: 9 }); assert.deepEqual(hub.histories[1][0].owners, { comfy: 2000 }); assert.equal(hub.history, hub.histories[0]);
  hub.usage.flush(); const h = new Hub(config, { logger: quiet }); h.loadHistory(); assert.equal(h.histories[1][0].used, 2000); assert.equal(h.usageReport({ days: 1, gpu: 1 }).owners[0].id, 'comfy');
});

test('a program LocalDeck starts is pinned to its GPU', () => {
  const { hub } = fakeHub(); const s = { id: 'x', startup: { type: 'command', argv: ['x'] }, gpu: { priority: 1, peakMB: 8000, device: 'auto', preempt: 'none' } };
  assert.equal(hub.gpuEnv(s), undefined, 'one GPU: nothing to choose');
  hub.state.gpus = two(23000, 500); hub.state.gpu = hub.state.gpus[0];
  assert.equal(hub.gpuEnv(s).CUDA_VISIBLE_DEVICES, '1'); assert.equal(hub.gpuEnv({ ...s, gpu: { ...s.gpu, device: 0 } }).CUDA_VISIBLE_DEVICES, '0');
  assert.equal(hub.gpuEnv({ ...s, gpu: { ...s.gpu, device: undefined } }), undefined); assert.equal(hub.gpuEnv({ ...s, startup: { type: 'pm2' } }), undefined);
});

// ---------- plugins ----------
test('plugins: channels, unload ways and alerts load; bad ones are reported, not fatal', async () => {
  const config = cfgFile({}); const dir = path.join(config.__dir, 'plugins'); fs.mkdirSync(dir); globalThis.__ldSent = [];
  fs.writeFileSync(path.join(dir, 'a.mjs'), `export default { name: 'A', version: '1', channels: [{ type: 'mychan', fields: ['url', 'apiKey'], async send(c, m) { globalThis.__ldSent.push(m.title); } }], unload: { 'my-app': { label: 'Mine', port: 9000, http: { path: '/free' } }, 'my-fn': { port: 1, run: async (s) => ({ ok: true, message: 'freed ' + s.url }) } }, alerts: (st) => st.boom ? (() => { throw new Error('x'); })() : [{ key: 'k', title: 'T', level: 'odd' }, { title: 'no key' }] };`);
  fs.writeFileSync(path.join(dir, 'b.mjs'), 'export default { name: "B" };'); fs.writeFileSync(path.join(dir, 'c.mjs'), 'this is not js'); fs.writeFileSync(path.join(dir, 'd.mjs'), 'export default { name: "D", channels: [{ type: "ntfy", send() {} }] };'); fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const p = new Plugins(config, { logger: quiet }); await p.load(); const by = Object.fromEntries(p.info().items.map((x) => [x.file, x]));
  assert.equal(by['a.mjs'].ok, true); assert.match(by['b.mjs'].error, /nothing in it/); assert.ok(by['c.mjs'].error); assert.match(by['d.mjs'].error, /ntfy already exists/); assert.equal(Object.keys(by).length, 4);
  assert.ok(channelTypes().includes('mychan')); assert.deepEqual(channelFields().mychan, ['url', 'apiKey']);
  assert.equal(resolveUnload({ ports: [9000], gpu: { unload: 'my-app' } }).url, 'http://127.0.0.1:9000/free'); assert.equal((await unloadService({ ports: [7], gpu: { unload: 'my-fn' } })).message, 'freed http://127.0.0.1:7');
  await createNotifier({ notify: { minLevel: 'info', channels: [{ type: 'mychan' }] } })({ level: 'warn', key: 'z', title: 'hello' }); assert.deepEqual(globalThis.__ldSent, ['hello']);
  assert.deepEqual(p.alerts({}).map((a) => [a.key, a.level]), [['plugin-a.mjs-k', 'warn']]); assert.deepEqual(p.alerts({ boom: 1 }), []); assert.match(p.info().items[0].error, /alerts: x/); assert.equal(p.alerts({}).length, 1);
  config.plugins.disabled = ['a.mjs']; await p.load(); assert.ok(!channelTypes().includes('mychan')); assert.ok(!('my-app' in PRESETS)); assert.equal(p.info().items[0].enabled, false);
  config.plugins.enabled = false; await p.load(); assert.equal(p.info().items.length, 0); assert.ok(channelTypes().includes('ntfy'));
});

test('the example plugin is valid', async () => {
  const mod = await import('../examples/plugins/slack-and-heat.mjs'); assert.equal(checkPlugin(mod.default), null);
  assert.equal(mod.default.alerts({ gpus: [{ index: 0, name: 'G', tempC: 90 }, { index: 1, tempC: 40 }] }).length, 1);
});

// ---------- discovery ----------
test('discovery does not offer LocalDeck to itself', () => {
  const snap = { processes: [{ pid: 5, ppid: 1, name: 'node.exe', cmd: 'node bin/localdeck.js' }, { pid: 6, ppid: 1, name: 'node.exe', cmd: 'node x.js' }], listen: [{ port: 8800, pid: 5 }, { port: 3000, pid: 6 }], gpuProcesses: [] };
  assert.deepEqual(candidatesFromSnapshot({ snap, services: [], projects: [], selfPid: 5 }).map((c) => c.service.ports), [[3000]]);
});

// ---------- HTTP ----------
test('API: reports, OOM, modes, backups, plugins, setup', async () => {
  const { hub, config, up } = fakeHub({ peers: [{ name: 'nas', url: 'https://nas.example', token: 'PEERSECRET' }] }); let rebuilt = 0; hub.startTimers = () => {}; hub.runJob = async () => {};
  const server = createServer({ hub, config, logger: quiet, rebuildAssistant: async () => { rebuilt++; } }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const H = { authorization: 'Bearer t', 'content-type': 'application/json', 'x-localdeck': '1' };
  const call = async (method, p, body, headers = H) => { const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; } return { s: r.status, j, h: r.headers }; };
  try {
    // nothing new is open without a login, except reporting an OOM from this machine
    for (const [m, p] of [['GET', '/api/gpu/report'], ['GET', '/api/gpu/report.csv'], ['GET', '/api/gpu/oom'], ['GET', '/api/modes'], ['POST', '/api/modes/class/start'], ['GET', '/api/backups'], ['GET', '/api/backups/export'], ['POST', '/api/backups/import'], ['GET', '/api/plugins'], ['GET', '/api/setup'], ['POST', '/api/setup'], ['GET', '/api/gpu/fit?mb=1']]) assert.equal((await call(m, p, m === 'POST' ? {} : undefined, { 'content-type': 'application/json' })).s, 401, p);
    const J = { 'content-type': 'application/json' };
    const rep = await call('POST', '/api/gpu/oom', { client: 'train<script>.py', triedMB: 2048, message: 'CUDA out of memory' }, J); assert.equal(rep.s, 200); assert.equal(hub.ooms[0].client, 'trainscript.py');
    assert.equal((await call('POST', '/api/gpu/oom', { client: 'x' }, { ...J, 'x-forwarded-for': '1.2.3.4' })).s, 401, 'not through a proxy or tailnet');
    assert.equal((await call('POST', '/api/gpu/oom', {}, J)).s, 400);
    assert.equal((await call('POST', `/api/gpu/oom/${encodeURIComponent(hub.ooms[0].id)}/dismiss`)).s, 200); assert.equal(hub.ooms[0].dismissed, true);
    assert.equal((await call('POST', '/api/modes/class/start', {}, { authorization: 'Bearer t', ...J })).s, 403, 'writes need the header');
    // reports
    hub.recordUsage({ gpus: hub.state.gpus, primary: hub.state.gpu, statuses: { comfy: { vramMB: 700 } }, now: new Date() });
    const r = await call('GET', '/api/gpu/report?days=1'); assert.equal(r.j.owners[0].id, 'comfy'); const csv = await call('GET', '/api/gpu/report.csv?days=1'); assert.match(csv.h.get('content-type'), /text\/csv/); assert.match(csv.j, /^time,gpu,.*comfy/);
    const fit = await call('GET', '/api/gpu/fit?mb=5000'); assert.equal(fit.j.verdict, 'now'); assert.equal(fit.j.mb, 5000); assert.equal((await call('GET', '/api/gpu/fit')).s, 400);
    assert.equal((await call('POST', '/api/gpu/lease', { client: 'c', mb: 10, gpu: 'left' }, J)).s, 400); assert.equal((await call('POST', '/api/gpu/lease', { client: 'c', mb: 10, gpu: 'auto' }, J)).j.lease.gpu, 0);
    // modes
    assert.equal((await call('GET', '/api/modes')).j.modes[0].plan.steps.length, 2);
    assert.equal((await call('PUT', '/api/modes', { modes: [{ id: 'Bad Id', start: [] }] })).s, 400); assert.equal((await call('PUT', '/api/modes', { modes: [{ id: 'ok', name: 'OK', start: ['ghost'] }] })).s, 400);
    const put = await call('PUT', '/api/modes', { modes: [{ id: 'ok', name: 'OK', start: ['tr'], holdFor: 'tr', holdMin: 99999, evil: 1 }] }); assert.deepEqual(config.modes, [{ id: 'ok', name: 'OK', unload: [], stop: [], start: ['tr'], holdFor: 'tr', holdMin: 1440 }]); assert.equal(put.s, 200);
    assert.equal((await call('POST', '/api/modes/ok/start')).s, 202); await hub.modeRun; assert.ok(up.has('tr')); assert.equal((await call('POST', '/api/modes/end', { restore: true })).s, 200); assert.equal((await call('POST', '/api/modes/ghost/start')).s, 404);
    // backups: compare, restore, export, import
    const list = (await call('GET', '/api/backups')).j; assert.ok(list.length >= 1); const cmp = await call('GET', `/api/backups/${list[0].id}`); assert.deepEqual(cmp.j.changes.map((c) => `${c.path} ${c.change}`).sort(), ['modes/class added', 'modes/ok removed']);
    assert.equal((await call('POST', `/api/backups/${list[0].id}/restore`)).s, 200); assert.equal(config.modes[0].id, 'class'); assert.equal(config.auth.token, 't'); assert.equal(rebuilt, 1); assert.ok((await call('GET', '/api/backups')).j.length > list.length);
    assert.equal((await call('GET', '/api/backups/20200101T000000000Z')).s, 404); assert.equal((await call('POST', '/api/backups/..%2F..%2Fconfig/restore')).s, 404);
    const ex = await call('GET', '/api/backups/export'); assert.match(ex.h.get('content-disposition'), /attachment/); assert.ok(!JSON.stringify(ex.j).includes('PEERSECRET')); assert.equal(ex.j.auth, undefined);
    assert.equal((await call('POST', '/api/backups/import', { hello: 1 })).s, 400); assert.equal((await call('POST', '/api/backups/import', { services: [{ id: 'BAD ID' }] })).s, 400); assert.equal((await call('POST', '/api/backups/import', { services: 'x' })).s, 400);
    assert.equal(config.services.length, 5, 'a refused import changes nothing');
    assert.equal((await call('POST', '/api/backups/import', { ...ex.j, auth: { token: 'EVIL' } })).s, 200); assert.equal(config.auth.token, 't'); assert.equal(config.peers[0].token, 'PEERSECRET');
    // a blank interval goes back to the default
    await call('POST', '/api/refresh', { values: { tickSec: 30 } }); assert.equal(refreshOf(config).tickSec, 30); await call('POST', '/api/refresh', { values: { tickSec: '' } }); assert.equal(refreshOf(config).tickSec, 8);
    // editing through the form keeps dependsOn, device and hidden fields
    const b = (await call('GET', '/api/services/tr')).j; const e = await call('PUT', '/api/services/tr', { ...b, stopAlso: undefined, dependsOn: ['db', 'tr'], gpu: { ...b.gpu, device: '1' } }); assert.equal(e.s, 200); assert.deepEqual([hub.service('tr').dependsOn, hub.service('tr').gpu.device, hub.service('tr').stopAlso], [['db'], 1, ['x.exe']]);
    assert.equal((await call('PUT', '/api/services/db', { id: 'db', dependsOn: ['web'] })).s, 400, 'a circle is refused');
    // plugins and setup
    assert.equal((await call('GET', '/api/plugins')).j.items.length, 0); assert.equal((await call('POST', '/api/plugins', { disabled: ['x.mjs'] })).s, 200);
    assert.equal((await call('GET', '/api/setup')).j.needed, false); const dir = tmp(); assert.equal((await call('POST', '/api/setup', { roots: [{ path: path.join(dir, 'nope') }] })).s, 400);
    const su = await call('POST', '/api/setup', { roots: [{ path: dir }], services: [{ id: 'fresh', name: 'Fresh', startup: { type: 'none' } }, { id: 'db', name: 'dup' }] }); assert.equal(su.s, 200); assert.equal(config.setupDone, true); assert.equal(config.projectRoots[0].path, path.resolve(dir)); assert.equal(hub.services.filter((s) => s.id === 'db').length, 1); assert.ok(hub.service('fresh'));
    // other computers: the token never comes back, and a rename or a wake address does not lose it
    config.peers[0].mac = '02:00:00:00:00:01'; let polled = 0; hub.pollPeers = async () => { polled++; hub.peers = { box: { name: 'box', ok: true, full: true } }; };
    const seen = (await call('GET', '/api/settings')).j.peers[0]; assert.ok(!JSON.stringify(seen).includes('PEERSECRET')); assert.equal(seen.state, null);
    assert.equal((await call('POST', '/api/settings', { peers: [{ ...seen, name: 'box' }] })).s, 200); assert.equal(polled, 1);
    assert.deepEqual(config.peers, [{ name: 'box', url: 'https://nas.example', mac: '02:00:00:00:00:01', token: 'PEERSECRET' }]); assert.equal((await call('GET', '/api/settings')).j.peers[0].state.full, true);
    await call('POST', '/api/settings', { peers: [{ name: 'nas', url: 'https://nas.example', token: ' NEWREAD ' }] }); assert.equal(config.peers[0].token, 'NEWREAD');
  } finally { server.close(); }
});

test('metrics and widget: OOM count, mode, every GPU', () => {
  const gpus = two(1000, 2000); const hub = { services: [], state: { gpu: gpus[0], gpus, oom24h: 2, mode: { name: 'Class' }, scheduler: { ok: true, deficit: 0, devices: [{ deficit: 0 }, { deficit: 5 }] } } };
  const m = metricsText(hub); assert.match(m, /localdeck_oom_24h 2/); assert.match(m, /gpu="1",name="B"\} 2097152000/);
  const w = widgetData(hub); assert.equal(w.gpus.length, 2); assert.equal(w.mode, 'Class'); assert.equal(w.scheduler, 'short'); assert.equal(widgetData({ services: [], state: { gpu: gpus[0], gpus: [gpus[0]] } }).gpus, undefined);
});

test('health checks accept "url" and { url }, and survive the service form', async () => {
  const { probe } = await import('../src/collectors/health.js'); const srv = http.createServer((q, r) => r.end('{"a":1}')); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${srv.address().port}/`;
  assert.equal((await probe(url)).ok, true); assert.deepEqual((await probe({ url })).json, { a: 1 }); assert.equal((await probe({})).ok, false); srv.closeAllConnections?.(); srv.close();
});

test('waiting for a real port: closed, then open, with a health check', async () => {
  const { hub } = fakeHub(); delete hub.isUpNow; hub.isUpNow = Hub.prototype.isUpNow; let healthy = false;
  const srv = http.createServer((q, r) => { r.statusCode = healthy ? 200 : 503; r.end('{}'); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port; const s = { id: 'p', ports: [port], health: { url: `http://127.0.0.1:${port}/` } };
  assert.equal(await hub.portsUp(s), true); assert.equal(await hub.isUpNow(s), false); setTimeout(() => { healthy = true; }, 50); assert.equal(await hub.waitUp(s, 5), true);
  await new Promise((r) => srv.close(r)); srv.closeAllConnections?.(); assert.equal(await hub.portsUp(s), false); assert.equal(await hub.waitUp(s, 0.05), false);
});

test('deploy steps work as lists and as plain commands', async () => {
  const { hub, config } = fakeHub(); const server = createServer({ hub, config, logger: quiet }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/services/web`, { method: 'PUT', headers: { authorization: 'Bearer t', 'x-localdeck': '1', 'content-type': 'application/json' }, body: JSON.stringify({ id: 'web', health: 'http://127.0.0.1:1/', deploy: { steps: ['npm run "my build"', ['git', 'status']] } }) });
  server.close(); assert.equal(r.status, 200); assert.deepEqual(hub.service('web').deploy.steps, [['npm', 'run', 'my build'], ['git', 'status']]); assert.deepEqual(hub.service('web').health, { url: 'http://127.0.0.1:1/' });
});
