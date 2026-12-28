import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pick } from '../web/fold.js';

const at = (a, b, more = {}) => ({ a, b, ...more });

test('the nearest edge is taken, and a whole block before a row in it', () => {
  assert.equal(pick([{ y: 680, cost: 0 }, { y: 760, cost: 0 }], [], 700, -100, 100), 20);
  assert.equal(pick([{ y: 690, cost: 25 }, { y: 680, cost: 0 }], [], 700, -100, 100), 20);
});
test('an edge out of reach is left alone', () => {
  assert.equal(pick([{ y: 500, cost: 0 }], [], 700, -100, 100), 0);
  assert.equal(pick([{ y: 850, cost: 0 }], [], 700, -100, 100), 0);
});
test('an edge that runs through a line of text is no edge', () => {
  assert.equal(pick([{ y: 690, cost: 0 }, { y: 740, cost: 0 }], [at(680, 702)], 700, -100, 100), -40);
});
test('the next line peeping out counts against an edge', () => {
  const edges = [{ y: 690, cost: 0 }, { y: 660, cost: 0 }];
  assert.equal(pick(edges, [], 700, -100, 100), 10);
  assert.equal(pick(edges, [at(694, 714, { text: true })], 700, -100, 100), 40);
});
test('an edge that moves faster needs a smaller step', () => {
  assert.equal(pick([{ y: 660, cost: 0, rate: 4 }], [], 700, -6, 22), 10);
  assert.equal(pick([{ y: 660, cost: 0, rate: 0 }], [], 700, -6, 22), 0);
});
