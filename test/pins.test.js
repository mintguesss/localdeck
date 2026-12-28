import { test } from 'node:test';
import assert from 'node:assert/strict';
import { row, settle, slots } from '../web/rig/pins.js';

const over = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const clear = (l, W, H) => { for (const [i, a] of l.entries()) { assert.ok(a.x >= -0.01 && a.y >= -0.01 && a.x + a.w <= W + 0.01 && a.y + a.h <= H + 0.01, `${i} is inside`); for (const b of l.slice(i + 1)) assert.ok(!over(a, b), 'nothing covers anything'); } };

test('words with room stay where they are', () => {
  const l = [{ x: 10, y: 10, w: 60, h: 20 }, { x: 200, y: 100, w: 60, h: 20 }];
  assert.deepEqual(settle(l, 388, 270).map((b) => [b.x, b.y]), [[10, 10], [200, 100]]);
});
test('words on top of each other move apart, inside the picture', () => {
  clear(settle([0, 1, 2, 3, 4].map((i) => ({ x: 330, y: 240 + i, w: 78, h: 21 })), 388, 270), 388, 270);
  clear(settle([{ x: -20, y: -9, w: 90, h: 21 }, { x: 5, y: 2, w: 90, h: 21 }, { x: 40, y: 0, w: 110, h: 21 }], 336, 180), 336, 180);
});
test('a row: each as wide as its model has room, side by side', () => {
  const xs = [30, 90, 150, 330]; const w = slots(xs, 388); assert.equal(w[0], 55); assert.equal(w[1], 55);
  const l = row(xs.map((x, i) => ({ x, y: 0, w: w[i], h: 30 })), 388); clear(l, 388, 100);
});
test('one word that wants to stand past the edge comes back in', () => {
  const [a] = row([{ x: 385, w: 80 }], 388); assert.equal(a.x, 308); const [b] = row([{ x: 3, w: 80 }], 388); assert.equal(b.x, 0);
});
