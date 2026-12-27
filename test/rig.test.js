// The rig style builds its models from numbers. No picture is drawn here; what
// is checked is that every shape is whole and that sizes stand for what they say.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAT, Model, curve, roundRect } from '../web/rig/kit.js';
import { apply, look, lens, mul, onto, place, project, turn } from '../web/rig/math.js';
import * as T from '../web/rig/things.js';
import { cleanLook } from '../src/look.js';
import { partAt } from '../web/base.js';
import { kindOf } from '../web/compare.js';
import { atPath } from '../src/server/via.js';
import { RIG, RIG_PRESETS, LOOK, START, PRESETS, contrast, pack, palette, presetsOf, toLch, unpack } from '../web/look.js';

const make = (fn) => { const m = new Model(); m.screens = []; m.spots = {}; fn(m); return m; };
const triangles = (m) => Object.values(m.sets).flatMap((s) => { const b = s.bytes(); const f = new Float32Array(b.buffer, 0, b.length / 4); const n = new Int8Array(b.buffer, 0, b.length); const out = []; for (let v = 0; v + 2 < s.n; v += 3) out.push([0, 1, 2].map((k) => { const o = (v + k) * 24; return { p: [f[o / 4], f[o / 4 + 1], f[o / 4 + 2]], n: [n[o + 12], n[o + 13], n[o + 14]] }; })); return out; });
const THINGS = {
  tower: (m) => T.tower(m, { disks: ['C', 'D', 'E'] }), 'tower without a card': (m) => T.tower(m, { gpu: false }), monitor: (m) => T.monitor(m), laptop: (m) => T.laptop(m), 'laptop, open': (m) => T.laptop(m, { inside: true, k: 1.25 }), nas: (m) => T.nas(m, { disks: 3 }), sign: (m) => T.sign(m), cable: (m) => T.cable(m, [[0, 0, 0], [2, 0, 1], [4, 0, 0]]),
  card: (m) => T.card(m, { blocks: 12 }), 'small card': (m) => T.card(m, { blocks: 4 }), cabinet: (m) => T.cabinet(m, [{ id: 'a' }, { id: 'b', dim: true, pull: 0.7 }, { id: 'c', pull: 1.1 }], 2), cubes: (m) => T.cubes(m, [{ id: 'a', gb: 40 }, { id: 'b', gb: 0.1 }], { gb: 12 }, 0.7), town: (m) => T.town(m, 0, [0, 0, 0], 7, 3, [{ name: 'x', n: 300 }, { name: 'y', n: 20 }, { free: true, n: 90 }]),
  shelf: (m) => T.shelf(m, [{ id: 'active', books: [{ id: 'p', name: 'p', busy: 1, slip: true, pull: true }] }, { id: 'done', books: [{ id: 'q', name: 'q', busy: 0, quiet: true }] }]), tank: (m) => T.tank(m, 'w', 0), bubble: (m) => T.bubble(m, 's', [0, 1, 0], 3.4, 1.1, 'busy'), tray: (m) => T.tray(m, 0, 40), dominoes: (m) => T.dominoes(m, [{ ok: true }, { ok: false }]),
};

test('rig: every model is whole, light, and faces outwards', () => {
  for (const [name, fn] of Object.entries(THINGS)) {
    const m = make(fn); const l = triangles(m); assert.ok(l.length > 100, name); assert.ok(l.length < 90000, `${name}: ${l.length} triangles`); assert.ok(m.parts.length < 65536); assert.equal(new Set(m.parts.map((p) => p.id)).size, m.parts.length, `${name}: a part twice`);
    for (const p of m.parts) assert.ok([...p.box[0], ...p.box[1], ...p.at, ...p.out].every(Number.isFinite) && p.box[0].every((v, i) => v <= p.box[1][i]), `${name}: ${p.id}`);
    let wrong = 0; for (const [a, b, c] of l) { assert.ok([...a.p, ...b.p, ...c.p].every(Number.isFinite), name); const u = b.p.map((v, i) => v - a.p[i]); const w = c.p.map((v, i) => v - a.p[i]); const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; if (Math.hypot(...x) < 1e-7) continue; const n = a.n.map((v, i) => v + b.n[i] + c.n[i]); if (x[0] * n[0] + x[1] * n[1] + x[2] * n[2] < 0) wrong++; }
    assert.ok(wrong / l.length < 0.01, `${name}: ${wrong} of ${l.length} look inwards`); for (const s of m.screens) assert.ok(s.at.length === 4 && s.ratio > 0 && m.parts.includes(s.part), name);
  }
});

test('rig: sizes mean what they say', () => {
  assert.ok(Math.abs((T.edge(24) / T.edge(3)) ** 3 - 8) < 1e-9, 'eight times the memory, eight times the volume'); const items = [{ n: 300 }, { n: 100 }, { n: 60 }, { n: 5 }, { n: 135, free: true }]; const l = T.squares(items, 7, 3); assert.equal(l.length, 5);
  for (const b of l) { assert.ok(Math.abs(b.w * b.h - b.n / 600 * 21) < 1e-6, 'ground is capacity'); assert.ok(b.x > -1e-9 && b.y > -1e-9 && b.x + b.w < 7 + 1e-6 && b.y + b.h < 3 + 1e-6); } for (const [i, a] of l.entries()) for (const b of l.slice(i + 1)) assert.ok(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6, 'no two on the same ground');
  assert.deepEqual(T.squares([{ n: 0 }], 2, 2).length, 1); const m = make((x) => T.tray(x, 0, 40)); assert.equal(m.parts.filter((p) => p.id.startsWith('sheet')).length, 12, 'a pile stops growing');
});

test('rig: text lands exactly on its screen, and a gauge knows its ends', () => {
  const vp = mul(lens(0.4, 1.6, 1, 50), look([3, 4, 12], [0, 1, 0])); const at = (p) => { const [x, y] = project(vp, p); return [(x + 1) * 400, (1 - y) * 250]; }; const corners = [[-1, 2, 0], [1, 2, 0.4], [1, 0, 0.4], [-1, 0, 0]].map(at); const m = onto(300, 200, corners);
  [[0, 0], [300, 0], [300, 200], [0, 200]].forEach(([x, y], i) => { const w = m[3] * x + m[7] * y + m[15]; assert.ok(Math.hypot((m[0] * x + m[4] * y + m[12]) / w - corners[i][0], (m[1] * x + m[5] * y + m[13]) / w - corners[i][1]) < 1e-6); });
  const g = make((x) => x.part('g', {}, (p) => p.gauge(0, -1, 1, (q) => q.box(2, 0.2, 0.2, 0.01)))); const b = g.sets.solid.bytes(); const f = new Float32Array(b.buffer); for (let v = 0; v < g.points; v++) { const x = f[v * 6]; assert.ok(Math.abs(b[v * 24 + 18] / 255 - (x + 1) / 2) < 0.01); assert.equal(b[v * 24 + 16], 5); }
  assert.deepEqual(apply(mul(place(1, 0, 0), turn(0, Math.PI / 2, 0)), [0, 0, 1]).map((v) => Math.round(v)), [2, 0, 0]); assert.equal(roundRect(2, 1, 0.2, 4).length, 20); const c = curve([[0, 0, 0], [1, 1, 0], [2, 0, 0]], 5); assert.deepEqual([c[0], c.at(-1)], [[0, 0, 0], [2, 0, 0]]);
});

test('rig is what a first visit shows; a look saved before that stays as it was, and each style keeps its own presets', () => {
  assert.equal(START.style, 'rig'); assert.deepEqual(START, { ...LOOK, ...RIG_PRESETS.neon }); assert.equal(LOOK.style, 'glass', 'the base of looks that were saved before there were two'); assert.equal(cleanLook({}).style, 'glass'); assert.equal(cleanLook({ style: 'rig', background: 'studio' }).style, 'rig'); assert.equal(cleanLook({ style: 'rig', background: 'studio' }).background, 'studio'); assert.equal(cleanLook({ style: 'x{}' }).style, 'glass'); assert.deepEqual(cleanLook(RIG), { ...LOOK, ...RIG }); assert.equal(presetsOf({ style: 'rig' }), RIG_PRESETS); assert.equal(presetsOf(LOOK), PRESETS); assert.equal(unpack(pack({ ...LOOK, ...RIG })).style, 'rig');
  for (const [k, p] of Object.entries(RIG_PRESETS)) { const c = palette(p); for (const x of [c.text, c.text2]) { assert.ok(contrast(x, c.page) >= 6, `${k}: words on the page`); assert.ok(contrast(x, c.surface) >= 6, `${k}: words on paper`); } assert.ok(contrast(c.light ? c.strong : c.series, c.page) >= 3, `${k}: the fill stands out`); }
});

test('rig: pages it does not know keep working, and its words exist', () => {
  const read = (f) => fs.readFileSync(path.join(import.meta.dirname, '..', 'web', f), 'utf8'); const words = read('i18n.js'); const code = read('rig/scenes.js') + read('rig/stage.js') + read('rig/panels.js') + read('pictures.js') + read('shared.js') + read('look-panel.js'); for (const m of code.matchAll(/\bt\('([\w-]+)'/g)) assert.ok(new RegExp(`\\b${m[1]}:`).test(words), m[1]); for (const m of read('rig/scenes.js').matchAll(/title: '([\w-]+)'/g)) assert.ok(words.includes(`${m[1]}:`), m[1]); for (const k of Object.keys(RIG_PRESETS)) assert.ok(words.includes(`lk_p_${k}:`), k);
  const known = /export const SCENES = \{ ([^}]+) \}/.exec(read('rig/scenes.js'))[1].split(', '); const views = /const VIEWS = \[([^\]]+)\]/.exec(read('app.js'))[1]; for (const k of known) assert.ok(['maint', 'boot'].includes(k) || views.includes(`'${k}'`), k); // the checks stand on the computer's first tab
});

test('rig: lights know their place, and every finish has a colour and a way to take light', () => {
  const m = make((x) => x.part('a', {}, (g) => g.led((p) => p[0], (q) => q.box(0.5, 0.1, 0.1, 0.01)).halo(1, 0.1))); const b = m.sets.solid.bytes(); assert.ok(b.length); for (let v = 0; v < m.points; v++) assert.equal(b[v * 24 + 16], MAT.led); const u = Array.from({ length: m.points }, (_, v) => b[v * 24 + 18]); assert.ok(Math.min(...u) < 5 && Math.max(...u) > 250, 'a ring runs through all the colours');
  const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'rig', 'stage.js'), 'utf8'); const gl = fs.readFileSync(path.join(import.meta.dirname, '..', 'web', 'rig', 'gl.js'), 'utf8'); const n = Object.keys(MAT).length; assert.equal(Math.max(...Object.values(MAT)), n - 1); assert.ok(gl.includes(`mats[${n}]`) && gl.includes(`how[${n}]`));
  const lists = [...src.matchAll(/how: \[(\[.*?\])\]/g)].map((x) => x[1].split('], [').length); assert.deepEqual(lists, [n, n], 'light and dark');
  for (const [name, fn] of Object.entries(THINGS)) for (const p of make(fn).parts) { const l = p.lamp ? (Array.isArray(p.lamp[0]) ? p.lamp : [p.lamp]) : []; for (const x of l) assert.ok(x.length === 6 && x.every(Number.isFinite) && x[3] > 0, `${name}: ${p.id}`); }
});

test('rig: every look has three colours for its lights that can be told apart', () => {
  for (const [k, p] of Object.entries(RIG_PRESETS)) { const { rgb } = palette(p); assert.equal(rgb.length, 3); assert.equal(new Set(rgb).size, 3, k); for (const [i, a] of rgb.entries()) { const [, C, h] = toLch(a); assert.ok(C > 0.05, k); const [, , o] = toLch(rgb[(i + 1) % 3]); const d = Math.abs(h - o) % 360; assert.ok(Math.min(d, 360 - d) > 25, `${k}: ${a}`); } }
});

test('rig: the end of an address names a part of the model, and the page stays the same', () => {
  const at = (h) => { const { page, part } = partAt(h); return `${page}|${part}`; };
  assert.equal(at(''), 'overview|'); assert.equal(at('#overview/gpu'), 'overview|gpu'); assert.equal(at('#services/web%20app'), 'services|web app'); assert.equal(at('#gpu/_other'), 'gpu|_other');
  assert.equal(at('#ai'), 'ai|'); assert.equal(at('#ai/talk/a%2Fb'), 'ai|a/b'); assert.equal(at('#ai/jobs'), 'ai/jobs|'); assert.equal(at('#ai/job/7'), 'ai/job/7|');
  assert.equal(at('#computer'), 'computer|'); assert.equal(at('#computer/home/shield'), 'computer|shield'); assert.equal(at('#computer/space/0.3'), 'computer/space|0.3'); assert.equal(at('#computer/memory'), 'computer/memory|'); assert.equal(at('#projects/web'), 'projects/web|'); assert.equal(at('#services/%'), 'services|%', 'an address cut short does not break the page');
});

test('computers: what each one looks like, and working together is never shown through another one', () => {
  assert.equal(kindOf({ battery: { pct: 80 } }), 'laptop'); assert.equal(kindOf({ gpu: { name: 'RTX 4060 Laptop GPU' } }), 'laptop'); assert.equal(kindOf({ mem: {}, disks: [{}, {}] }), 'nas'); assert.equal(kindOf({ mem: {}, gpu: { name: 'RTX 4090' }, disks: [{}, {}] }), 'tower'); assert.equal(kindOf({}), 'tower');
  assert.equal(atPath('my pc', 'gpu'), '/at/my%20pc/#gpu'); assert.equal(atPath('my pc', 'all'), '/at/my%20pc/'); assert.equal(atPath('my pc', '"><x'), '/at/my%20pc/');
});
