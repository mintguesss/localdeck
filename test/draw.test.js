import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bubbles, cells, hill, howFar, lanes, stops, treemap } from '../web/draw.js';

test('treemap: every size gets its share of the area, inside the frame, none on top of another', () => {
  const l = [60, 25, 9, 4, 1.5, 0.5].map((n, i) => ({ n, id: i })); const r = treemap(l, 800, 300); assert.equal(r.length, 6);
  for (const x of r) { assert.ok(Math.abs(x.w * x.h - x.n / 100 * 240000) < 1, `${x.id}`); assert.ok(x.x > -0.01 && x.y > -0.01 && x.x + x.w < 800.01 && x.y + x.h < 300.01); }
  for (const a of r) for (const b of r) if (a !== b) assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01);
  assert.deepEqual(treemap([], 10, 10), []); assert.deepEqual(treemap([{ n: 1 }], 0, 10), []);
});

test('bubbles: none overlaps, all of them fit, the biggest stays the biggest', () => {
  for (const [w, h] of [[900, 320], [340, 380]]) {
    const r = bubbles([6000, 5200, 3100, 1900, 1800, 1150, 420, 300, 200, 90, 40, 12].map((n, id) => ({ n, id })), w, h); assert.equal(r.length, 12);
    for (const a of r) { assert.ok(a.x - a.r > -0.5 && a.x + a.r < w + 0.5 && a.y - a.r > -0.5 && a.y + a.r < h + 0.5); for (const b of r) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 0.01); }
    assert.equal(r[0].r, Math.max(...r.map((x) => x.r)));
  }
  assert.equal(bubbles([{ n: 5 }], 200, 100).length, 1); assert.deepEqual(bubbles([], 200, 100), []);
});

test('stops: older copies before GitHub, unpushed work after it, those at one commit together', () => {
  const r = stops([{ c: 'a', behind: 4 }, { c: 'b', behind: 0, ahead: 0 }, { c: 'c', ahead: 2 }, { c: 'd', behind: 4, ahead: 1 }]);
  assert.deepEqual(r.stops.map((s) => [s.at, s.hub, s.on.map((x) => x.c).join('')]), [[-4, false, 'ad'], [0, true, 'b'], [2, false, 'c']]); assert.deepEqual(r.gaps, [4, 2]);
  assert.deepEqual(stops([{ c: 'a', behind: 1 }]).stops.map((s) => s.on.length), [1, 0]); // GitHub is there even when nobody stands on it
});

test('cells: shares are kept, small ones stay visible, and there are never more than there is room', () => {
  const r = cells([{ id: 'a', n: 6000 }, { id: 'b', n: 3000 }, { id: 'c', n: 40 }], 12000, 96); assert.equal(r.length, 96); const n = (id) => r.filter((x) => x?.id === id).length; assert.equal(n('a'), 48 - (n('a') === 47 ? 1 : 0)); assert.ok(n('b') >= 23 && n('b') <= 24); assert.equal(n('c'), 1); assert.ok(r.at(-1) === null);
  assert.equal(cells([{ id: 'a', n: 99999 }], 1000, 10).filter(Boolean).length, 10); assert.equal(cells([], 1000, 10).filter(Boolean).length, 0);
});

test('lanes and hills', () => {
  assert.deepEqual(lanes([null, null, 1, 1, 0.5, 0, 0, 1]).map((x) => [x.k, x.i, x.n]), [['none', 0, 2], ['up', 2, 2], ['part', 4, 1], ['down', 5, 2], ['up', 7, 1]]);
  assert.match(hill([0, 3, 1], 100, 20), /^M0 20L0\.0 20\.0C.*L100 20Z$/); assert.equal(hill([1], 10, 10), '');
});

test('how far: a step never fills up by itself, never goes back, and the last one over is all of it', () => {
  const plan = [5, 36, 12]; let was = 0; for (const n of [1, 2, 3]) { const before = plan.slice(0, n - 1).reduce((a, v) => a + v, 0) / 53; const after = plan.slice(0, n).reduce((a, v) => a + v, 0) / 53; for (const s of [0, 1, 5, 20, 60, 600]) { const v = howFar(plan, n, s); assert.ok(v >= was && v >= before && v < after, `${n} ${s} ${v}`); was = v; } was = after; }
  assert.equal(howFar(plan, 4, 0), 1);
});
