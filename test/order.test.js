import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { changePlan, reorder, seenPeaks } from '../src/gpu/order.js';
import { plan } from '../src/gpu/scheduler.js';

const svc = (id, priority, peakMB = 4000) => ({ id, gpu: { priority, peakMB, preempt: 'unload' } });
const list = [svc('a', 100), { id: 'web' }, svc('b', 50), svc('c', 10)];

test('a new order keeps the numbers people chose', () => {
  assert.deepEqual(reorder(list, ['c', 'a', 'b']), { c: 100, a: 50, b: 10 });
});

test('equal numbers are pulled apart, and never go below zero', () => {
  assert.deepEqual(reorder([svc('a', 50), svc('b', 50), svc('c', 50)], ['b', 'c', 'a']), { b: 50, c: 49, a: 48 });
  const z = reorder([svc('a', 0), svc('b', 0), svc('c', 0)], ['b', 'c', 'a']); assert.ok(z.b > z.c && z.c > z.a && z.a >= 0);
});

test('an order that misses a service, repeats one or names a stranger is refused', () => {
  for (const o of [['a', 'b'], ['a', 'a', 'b'], ['a', 'b', 'x'], 'abc']) assert.ok(changePlan(list, { order: o }).error, String(o));
});

test('one number at a time, and only sensible ones', () => {
  const r = changePlan(list, { id: 'c', priority: 70 }); assert.deepEqual(r.changed, [{ id: 'c', priority: 70 }]); assert.equal(r.services[3].gpu.preempt, 'unload'); assert.equal(list[3].gpu.priority, 10);
  assert.deepEqual(changePlan(list, { id: 'b', peakMB: 9000 }).changed, [{ id: 'b', peakMB: 9000 }]); assert.deepEqual(changePlan(list, { id: 'c', priority: 10 }).changed, []);
  for (const b of [{ id: 'c', priority: -1 }, { id: 'c', priority: 1.5 }, { id: 'c', priority: '5' }, { id: 'c', priority: 1001 }, { id: 'web', priority: 5 }, { id: 'zz', priority: 5 }, { id: 'c' }, {}]) assert.ok(changePlan(list, b).error, JSON.stringify(b));
});

test('after dragging, the one at the bottom steps aside first', () => {
  const s = changePlan(list, { order: ['c', 'b', 'a'] }).services.filter((x) => x.gpu).map((x) => ({ id: x.id, priority: x.gpu.priority, usageMB: 3000, preempt: 'unload' }));
  const p = plan({ totalMB: 10000, usedMB: 9000, safetyMB: 0, workloads: s.filter((x) => x.id !== 'c'), demands: [{ owner: 'c', mb: 3500, priority: 100 }] });
  assert.equal(p.actions[0].id, 'a');
});

test('the most a service used becomes a peak that fits it', () => {
  assert.deepEqual(seenPeaks([{ o: { a: 3000 }, q: { a: 5100 } }, { q: { a: 4000, b: 50, gone: 9000 } }], list), { a: { mb: 5100, fitMB: 5300 } });
});

test('the lights of the rig stay in the colours that were chosen', () => {
  for (const f of ['stage.js', 'scenes.js', 'rig.css']) assert.doesNotMatch(fs.readFileSync(new URL(`../web/rig/${f}`, import.meta.url), 'utf8'), /data-mood|A\.mood|mood\(\)/, f);
});
