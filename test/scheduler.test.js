import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, decideLease, GpuScheduler, isActive } from '../src/gpu/scheduler.js';

const workloads = [
  { id: 'nobook', priority: 100, usageMB: 200, preempt: 'none' },
  { id: 'cabine', priority: 50, usageMB: 4200, preempt: 'stop-service' },
  { id: 'ollama', priority: 10, usageMB: 3000, preempt: 'ollama-unload' },
];

test('no demand, nothing to do', () => {
  const p = plan({ totalMB: 12000, usedMB: 8000, safetyMB: 500, workloads, demands: [] });
  assert.equal(p.actions.length, 0);
});

test('nobook needs memory: unload Ollama first, then stop Cabine only if still short', () => {
  // free = 12000 - 8000 - 500 = 3500; nobook needs 8300 - 200 = 8100; deficit 4600
  const p = plan({ totalMB: 12000, usedMB: 8000, safetyMB: 500, workloads, demands: [{ owner: 'nobook', mb: 8300, priority: 100 }] });
  assert.equal(p.deficit, 4600);
  assert.deepEqual(p.actions.map((a) => a.id), ['ollama', 'cabine']);
});

test('Ollama alone is enough when the deficit is small', () => {
  const p = plan({ totalMB: 12000, usedMB: 8000, safetyMB: 500, workloads, demands: [{ owner: 'nobook', mb: 5000, priority: 100 }] });
  assert.deepEqual(p.actions.map((a) => a.id), ['ollama']);
});

test('never preempts a workload with equal or higher priority', () => {
  const p = plan({ totalMB: 12000, usedMB: 11000, safetyMB: 0, workloads, demands: [{ owner: 'ollama', mb: 9000, priority: 10 }] });
  assert.equal(p.actions.length, 0);
  assert.ok(p.deficit > 0);
});

test('preempt "none" is never touched', () => {
  const p = plan({ totalMB: 12000, usedMB: 11500, safetyMB: 0, workloads, demands: [{ owner: 'x', mb: 9000, priority: 200 }] });
  assert.ok(!p.actions.some((a) => a.id === 'nobook'));
});

test('lease: grant when it fits, preempt lower priority, otherwise wait', () => {
  assert.equal(decideLease({ totalMB: 12000, usedMB: 4000, workloads, request: { client: 'a', mb: 2000, priority: 30 } }).decision, 'grant');
  const d = decideLease({ totalMB: 12000, usedMB: 11000, workloads, request: { client: 'b', mb: 3000, priority: 30 } });
  assert.equal(d.decision, 'grant-after-preempt');
  assert.deepEqual(d.actions.map((a) => a.id), ['ollama']);
  assert.equal(decideLease({ totalMB: 12000, usedMB: 11900, workloads, request: { client: 'c', mb: 9000, priority: 5 } }).decision, 'wait');
  assert.equal(decideLease({ totalMB: 12000, usedMB: 11900, safetyMB: 600, workloads, request: { client: 'c', mb: 0, priority: 5 } }).decision, 'grant', 'needs nothing on top of what it has');
});

test('isActive reads nested JSON paths', () => {
  assert.equal(isActive({ path: 'active_sessions', nonEmpty: true }, { json: { active_sessions: ['x'] } }), true);
  assert.equal(isActive({ path: 'active_sessions', nonEmpty: true }, { json: { active_sessions: [] } }), false);
  assert.equal(isActive({ path: 'a.b', equals: 'busy' }, { json: { a: { b: 'busy' } } }), true);
  assert.equal(isActive({ path: 'a' }, null), false);
});

function makeScheduler(over = {}) {
  const calls = [];
  const config = { gpu: { enforce: true, safetyMB: 500, restoreAfterSec: 0, defaultLeasePriority: 30, ...over } };
  let t = new Date('2026-12-21T09:00:00');
  const s = new GpuScheduler({
    config, now: () => t,
    executors: {
      unloadOllama: async () => { calls.push('unload'); return { ok: true, message: 'ok' }; },
      stopService: async (svc) => { calls.push(`stop:${svc.id}`); return { ok: true, message: 'ok' }; },
      startService: async (svc) => { calls.push(`start:${svc.id}`); return { ok: true, message: 'ok' }; },
    },
  });
  return { s, calls, advance: (ms) => { t = new Date(t.getTime() + ms); } };
}

const services = [
  { id: 'nobook', gpu: { priority: 100, peakMB: 8300, preempt: 'none', activeProbe: { path: 'active_sessions', nonEmpty: true } } },
  { id: 'cabine', gpu: { priority: 50, peakMB: 5000, preempt: 'stop-service' } },
  { id: 'ollama', gpu: { priority: 10, peakMB: 9000, preempt: 'ollama-unload' } },
];
const statuses = (cabineUp = true) => ({ nobook: { up: true, vramMB: 200 }, cabine: { up: cabineUp, vramMB: cabineUp ? 4200 : 0 }, ollama: { up: true, vramMB: 3000 } });

test('runtime: active nobook session frees memory, then restores Cabine afterwards', async () => {
  const { s, calls, advance } = makeScheduler();
  const busy = { nobook: { json: { active_sessions: ['s1'] } } };
  await s.tick({ gpu: { totalMB: 12000, usedMB: 8000 }, services, statuses: statuses(), activeWindows: [], probes: busy });
  assert.deepEqual(calls, ['unload', 'stop:cabine']);
  assert.ok(s.preempted.has('cabine'));
  // still busy: no restore, cooldown prevents repeating
  await s.tick({ gpu: { totalMB: 12000, usedMB: 3000 }, services, statuses: statuses(false), activeWindows: [], probes: busy });
  assert.deepEqual(calls, ['unload', 'stop:cabine']);
  // session over, enough free memory -> Cabine comes back
  advance(1000);
  await s.tick({ gpu: { totalMB: 12000, usedMB: 2000 }, services, statuses: statuses(false), activeWindows: [], probes: { nobook: { json: { active_sessions: [] } } } });
  assert.deepEqual(calls, ['unload', 'stop:cabine', 'start:cabine']);
  assert.equal(s.preempted.size, 0);
});

test('runtime: advise mode records but does not act', async () => {
  const { s, calls } = makeScheduler({ enforce: false });
  const r = await s.tick({ gpu: { totalMB: 12000, usedMB: 8000 }, services, statuses: statuses(), activeWindows: [{ for: 'nobook', start: '09:00', end: '12:00' }], probes: {} });
  assert.equal(calls.length, 0);
  assert.ok(r.executed.every((e) => e.dryRun));
});

test('runtime: leases are granted, renewed, expire and release', async () => {
  const { s, advance } = makeScheduler();
  const ctx = { gpu: { totalMB: 12000, usedMB: 2000 }, services, statuses: statuses() };
  const r = await s.requestLease({ client: 'test', mb: 1000, ttlSec: 60 }, ctx);
  assert.equal(r.decision, 'grant');
  assert.ok(s.renewLease(r.lease.id, 60));
  advance(61000);
  s.demands({ services, statuses: statuses(), activeWindows: [], probes: {} });
  assert.equal(s.leases.size, 0);
  const r2 = await s.requestLease({ client: 'test2', mb: 1000 }, ctx);
  assert.equal(s.releaseLease(r2.lease.id), true);
});

test('admission blocks a low-priority start while a higher one holds a reservation', async () => {
  const { s } = makeScheduler();
  await s.tick({ gpu: { totalMB: 12000, usedMB: 9000 }, services, statuses: statuses(false), activeWindows: [], probes: { nobook: { json: { active_sessions: ['x'] } } } });
  const a = s.admission(services[1], { totalMB: 12000, usedMB: 9000 }, statuses(false));
  assert.equal(a.ok, false);
});

test('runtime: a lease for an owner that already holds memory only needs the difference', async () => {
  const { s } = makeScheduler();
  const ctx = { gpu: { totalMB: 12000, usedMB: 9000 }, services, statuses: statuses() };
  const r = await s.requestLease({ client: 'assistant', mb: 4000, owner: 'ollama' }, ctx); // 3000 already loaded
  assert.equal(r.decision, 'grant');
  const w = await s.requestLease({ client: 'big', mb: 6000, owner: 'ollama' }, { ...ctx, gpu: { totalMB: 12000, usedMB: 11000 } });
  assert.equal(w.decision, 'wait');
  assert.match(w.reason, /short/);
});
