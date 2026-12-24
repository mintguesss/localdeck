// A small modelling kit. Everything on the stage is built here from a few
// numbers: rounded boxes, turned profiles, tubes, fan blades. No model files.
//
// A Model is a list of parts. A part has its own place, a direction it moves in
// when the model is taken apart, and points that remember which part they belong
// to, so the whole model is drawn in one go.
import { identity, mul, place, turn, apply, dir } from './math.js';

export const MAT = { body: 0, stone: 1, tint: 2, dark: 3, metal: 4, gauge: 5, screen: 6, glass: 7, board: 8, copper: 9, light: 10, paper: 11, led: 12, blade: 13, gloss: 14, gold: 15, skin: 16, carbon: 17, paint: 18, city: 19, hex: 20 };
const STRIDE = 24;

class Points {
  constructor() { this.size = 1 << 14; this.buf = new ArrayBuffer(this.size * STRIDE); this.f = new Float32Array(this.buf); this.i8 = new Int8Array(this.buf); this.u8 = new Uint8Array(this.buf); this.u16 = new Uint16Array(this.buf); this.n = 0; }
  add(p, n, mat, edges, u, part) {
    if (this.n >= this.size) { const old = this.u8; this.size *= 2; this.buf = new ArrayBuffer(this.size * STRIDE); this.f = new Float32Array(this.buf); this.i8 = new Int8Array(this.buf); this.u8 = new Uint8Array(this.buf); this.u16 = new Uint16Array(this.buf); this.u8.set(old); }
    const o = this.n * STRIDE; const a = o >> 2; this.f[a] = p[0]; this.f[a + 1] = p[1]; this.f[a + 2] = p[2];
    this.i8[o + 12] = Math.round(n[0] * 127); this.i8[o + 13] = Math.round(n[1] * 127); this.i8[o + 14] = Math.round(n[2] * 127);
    this.u8[o + 16] = mat; this.u8[o + 17] = edges; this.u8[o + 18] = Math.max(0, Math.min(255, Math.round(u * 255))); this.u16[(o + 20) >> 1] = part; this.n++;
  }
  bytes() { return this.u8.subarray(0, this.n * STRIDE); }
}

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// Draws into one part. `u` is where a point lies along a gauge, 0 to 1.
class Pen {
  constructor(out, part) { this.out = out; this.part = part; this.m = identity(); this.mat = MAT.body; this.u = null; this.ext = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]]; }
  with(m, fn) { const was = this.m; this.m = mul(was, m); fn(this); this.m = was; return this; }
  at(x, y, z, fn) { return this.with(place(x, y, z), fn); }
  turn(x, y, z, fn) { return this.with(turn(x, y, z), fn); }
  of(mat, fn = null) { if (!fn) { this.mat = MAT[mat]; return this; } const was = this.mat; this.mat = MAT[mat]; fn(this); this.mat = was; return this; }
  // everything drawn inside is a gauge that fills along one axis, from a to b
  gauge(axis, a, b, fn) { const was = [this.u, this.mat]; this.u = (p) => (p[axis] - a) / (b - a); this.mat = MAT.gauge; fn(this); [this.u, this.mat] = was; return this; }
  // LEDs: `by` says where along the run of colours a point sits, 0 to 1
  led(by, fn) { const was = [this.u, this.mat]; this.u = typeof by === 'number' ? () => by : by; this.mat = MAT.led; fn(this); [this.u, this.mat] = was; return this; }
  // a flat ring of light around z, its colours going once around
  halo(r, w, h = 0.04, N = 48) {
    const P = (q, z, t) => [q * Math.cos(t), q * Math.sin(t), z]; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2; const b = (i + 1) / N * Math.PI * 2; this.led((p) => { let t = Math.atan2(p[1], p[0]); if (t < a - 0.01) t += Math.PI * 2; return Math.min(1, t / (Math.PI * 2)); }, (g) => { g.quad(P(r - w, h, a), P(r, h, a), P(r, h, b), P(r - w, h, b)); g.quad(P(r, h, a), P(r, 0, a), P(r, 0, b), P(r, h, b)); g.quad(P(r - w, 0, a), P(r - w, h, a), P(r - w, h, b), P(r - w, 0, b)); }); } return this;
  }
  // the edges of a box as thin strips of light
  edges(w, h, d, t = 0.03) { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { this.at(0, a * h / 2, b * d / 2, (g) => g.box(w + t, t, t, 0.006, 1)); this.at(a * w / 2, 0, b * d / 2, (g) => g.box(t, h + t, t, 0.006, 1)); this.at(a * w / 2, b * h / 2, 0, (g) => g.box(t, t, d + t, 0.006, 1)); } return this; }
  dot(p, n, edges) { const w = apply(this.m, p); for (let i = 0; i < 3; i++) { if (w[i] < this.ext[0][i]) this.ext[0][i] = w[i]; if (w[i] > this.ext[1][i]) this.ext[1][i] = w[i]; } this.out.add(w, norm(dir(this.m, n)), this.mat, edges, this.u ? this.u(p) : 0, this.part); }
  tri(a, b, c, na, nb, nc, edges = 7) { const n = na || norm(cross(sub(b, a), sub(c, a))); this.dot(a, n, edges); this.dot(b, nb || n, edges); this.dot(c, nc || n, edges); }
  // four corners, counter-clockwise from outside; the wire view leaves the diagonal out
  quad(a, b, c, d, na, nb, nc, nd) { const n = na || norm(cross(sub(b, a), sub(c, a))); this.tri(a, b, c, n, nb || n, nc || n, 5); this.tri(a, c, d, n, nc || n, nd || n, 3); }

  // a box with rounded edges, around the middle
  box(w, h, d, r = 0.04, seg = 2) {
    const half = [w / 2, h / 2, d / 2]; r = Math.min(r, half[0] * 0.999, half[1] * 0.999, half[2] * 0.999); if (r < 0.012) seg = 1;
    const cuts = half.map((s) => { const l = []; for (let i = seg; i >= 0; i--) l.push(-(s - r) - r * Math.tan(i / seg * Math.PI / 4)); for (let i = 0; i <= seg; i++) l.push(s - r + r * Math.tan(i / seg * Math.PI / 4)); return l; });
    const inner = half.map((s) => s - r); const on = (p) => { const c = p.map((v, i) => Math.max(-inner[i], Math.min(inner[i], v))); const n = norm(sub(p, c)); return [[c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r], n]; };
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
      const [i, j] = s > 0 ? [(ax + 1) % 3, (ax + 2) % 3] : [(ax + 2) % 3, (ax + 1) % 3]; const A = cuts[i]; const B = cuts[j]; const pt = (x, y) => { const p = [0, 0, 0]; p[ax] = s * half[ax]; p[i] = A[x]; p[j] = B[y]; return on(p); };
      for (let x = 0; x < A.length - 1; x++) for (let y = 0; y < B.length - 1; y++) { const [a, na] = pt(x, y); const [b, nb] = pt(x + 1, y); const [c, nc] = pt(x + 1, y + 1); const [e, ne] = pt(x, y + 1); this.quad(a, b, c, e, na, nb, nc, ne); }
    }
    return this;
  }
  // a profile [[radius, height], …] turned around the y axis; corners sharper than ~35° stay sharp
  lathe(list, seg = 32, from = 0, to = Math.PI * 2) {
    const nor = list.slice(1).map((p, i) => norm([p[1] - list[i][1], list[i][0] - p[0], 0])); const soft = (i) => i > 0 && i < nor.length && nor[i - 1][0] * nor[i][0] + nor[i - 1][1] * nor[i][1] > 0.8; const mid = (a, b) => norm([a[0] + b[0], a[1] + b[1], 0]);
    for (let i = 0; i < nor.length; i++) {
      const [r0, y0] = list[i]; const [r1, y1] = list[i + 1]; const n0 = soft(i) ? mid(nor[i - 1], nor[i]) : nor[i]; const n1 = soft(i + 1) ? mid(nor[i], nor[i + 1]) : nor[i];
      for (let k = 0; k < seg; k++) {
        const a = from + (to - from) * k / seg; const b = from + (to - from) * (k + 1) / seg; const P = (r, y, t) => [r * Math.cos(t), y, -r * Math.sin(t)]; const N = (n, t) => [n[0] * Math.cos(t), n[1], -n[0] * Math.sin(t)];
        if (r0 < 1e-6) this.tri(P(0, y0, a), P(r1, y1, b), P(r1, y1, a), N(n0, a), N(n1, b), N(n1, a), 5); else if (r1 < 1e-6) this.tri(P(r0, y0, a), P(r0, y0, b), P(0, y1, a), N(n0, a), N(n0, b), N(n1, a), 7);
        else this.quad(P(r0, y0, a), P(r0, y0, b), P(r1, y1, b), P(r1, y1, a), N(n0, a), N(n0, b), N(n1, b), N(n1, a));
      }
    }
    return this;
  }
  // a cylinder standing on y = 0
  rod(r, h, seg = 32, b = 0.03) { b = Math.min(b, r * 0.5, h * 0.45); return this.lathe([[0, 0], [r - b, 0], [r - b * 0.3, b * 0.3], [r, b], [r, h - b], [r - b * 0.3, h - b * 0.3], [r - b, h], [0, h]], seg); }
  pipe(r, w, h, seg = 40) { return this.lathe([[r - w, 0], [r, 0], [r, h], [r - w, h], [r - w, 0]], seg); }
  // a round cord along a list of points
  tube(path, r, seg = 10) {
    let up = [0, 1, 0]; const rings = path.map((p, i) => { const t = norm(sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)])); let s = cross(up, t); if (Math.hypot(...s) < 1e-3) s = [1, 0, 0]; s = norm(s); up = norm(cross(t, s)); const l = []; for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2; const n = [0, 1, 2].map((j) => s[j] * Math.cos(a) + up[j] * Math.sin(a)); l.push([[0, 1, 2].map((j) => p[j] + n[j] * r), n]); } return l; });
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) { const [a, b, c, d] = [rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]]; this.quad(a[0], b[0], c[0], d[0], a[1], b[1], c[1], d[1]); }
    return this;
  }
  // a flat outline [[x, y], …], counter-clockwise, given a thickness; good for shapes you can see all of from their middle
  plate(line, depth, b = 0.03) {
    const n = line.length; const h = depth / 2; const mid = [line.reduce((a, p) => a + p[0], 0) / n, line.reduce((a, p) => a + p[1], 0) / n]; const side = line.map((p, i) => { const q = line[(i + 1) % n]; return norm([q[1] - p[1], p[0] - q[0], 0]); }); const cor = line.map((p, i) => { const a = side[(i + n - 1) % n]; const c = side[i]; const m = norm([a[0] + c[0], a[1] + c[1], 0]); const k = 1 / Math.max(0.4, m[0] * a[0] + m[1] * a[1]); return [m, k]; });
    const at = (i, z, off) => { const [m, k] = cor[i % n]; return [line[i % n][0] - m[0] * k * off, line[i % n][1] - m[1] * k * off, z]; }; const soft = (i) => { const a = side[(i + n - 1) % n]; const c = side[i % n]; return a[0] * c[0] + a[1] * c[1] > 0.75; };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const n0 = soft(i) ? cor[i][0] : side[i]; const n1 = soft(j) ? cor[j][0] : side[i]; const up = (v, s) => norm([v[0], v[1], s]);
      this.quad(at(i, -h + b, 0), at(j, -h + b, 0), at(j, h - b, 0), at(i, h - b, 0), n0, n1, n1, n0); this.quad(at(i, h - b, 0), at(j, h - b, 0), at(j, h, b), at(i, h, b), up(n0, 1), up(n1, 1), up(n1, 1), up(n0, 1)); this.quad(at(j, -h + b, 0), at(i, -h + b, 0), at(i, -h, b), at(j, -h, b), up(n1, -1), up(n0, -1), up(n0, -1), up(n1, -1));
      this.tri([mid[0], mid[1], h], at(i, h, b), at(j, h, b), [0, 0, 1], [0, 0, 1], [0, 0, 1], 1); this.tri([mid[0], mid[1], -h], at(j, -h, b), at(i, -h, b), [0, 0, -1], [0, 0, -1], [0, 0, -1], 1);
    }
    return this;
  }
  // the turning part of a fan, facing +z
  blades(r, count = 9, hub = 0.3, twist = 0.55) {
    this.turn(Math.PI / 2, 0, 0, (g) => g.rod(r * hub, r * 0.2, 24, r * 0.05)); const S = 6; const at = (a, t, s) => { const q = r * (hub * 0.9 + (0.96 - hub * 0.9) * s); const bend = a + t * (0.62 - 0.12 * s) + s * 0.5; return [q * Math.cos(bend), q * Math.sin(bend), r * 0.1 + (0.5 - t) * r * twist * (0.5 - 0.22 * s)]; };
    for (let k = 0; k < count; k++) { const a = k / count * Math.PI * 2; for (let i = 0; i < 4; i++) for (let j = 0; j < S; j++) { const [p, q, v, w] = [at(a, i / 4, j / S), at(a, i / 4, (j + 1) / S), at(a, (i + 1) / 4, (j + 1) / S), at(a, (i + 1) / 4, j / S)]; this.quad(p, q, v, w); } }
    return this;
  }
}

export class Model {
  constructor() { this.parts = []; this.sets = { solid: new Points(), glass: new Points(), live: new Points() }; }
  // grow: how much bigger it gets when taken apart · lamp: light it throws on what is near, [x, y, z, reach, place on the run of colours, power]
  // phase, span: which stretch of the run of colours its LEDs show · loose: the camera does not make room for it
  // at: where it sits · out: how far it moves when taken apart · kind: solid, glass or live (turns all the time)
  part(id, { at = [0, 0, 0], out = [0, 0, 0], rot = null, kind = 'solid', order = 0, pick = '', pin = null, spin = null, grow = 1, lamp = null, phase = 0, span = 1, power = 1, loose = false } = {}, draw) {
    const i = this.parts.length; const pen = new Pen(this.sets[kind], i); draw(pen);
    const p = { id, i, at, out, rot, kind, order, pick, spin, box: pen.ext[0][0] > pen.ext[1][0] ? [[0, 0, 0], [0, 0, 0]] : pen.ext, level: 0, tint: 0, glow: 0, fill: null, lift: 0, phase, span, power, grow, lamp, loose }; p.pin = pin || p.box[0].map((v, k) => (v + p.box[1][k]) / 2); this.parts.push(p); return p;
  }
  get(id) { return this.parts.find((p) => p.id === id); }
  all(pick) { return this.parts.filter((p) => p.pick === pick); }
  get points() { return this.sets.solid.n + this.sets.glass.n + this.sets.live.n; }
}

// an outline with rounded corners, counter-clockwise
export function roundRect(w, h, r, seg = 5) { const l = []; for (const [x, y, a] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 1], [-w / 2 + r, -h / 2 + r, 2], [w / 2 - r, -h / 2 + r, 3]]) for (let i = 0; i <= seg; i++) { const t = (a + i / seg) * Math.PI / 2; l.push([x + r * Math.cos(t), y + r * Math.sin(t)]); } return l; }
// a smooth line through a few points
export function curve(pts, steps = 10) { const P = [pts[0], ...pts, pts.at(-1)]; const out = []; for (let i = 1; i < P.length - 2; i++) for (let k = 0; k < steps; k++) { const t = k / steps; out.push([0, 1, 2].map((j) => 0.5 * (2 * P[i][j] + (P[i + 1][j] - P[i - 1][j]) * t + (2 * P[i - 1][j] - 5 * P[i][j] + 4 * P[i + 1][j] - P[i + 2][j]) * t * t + (3 * P[i][j] - P[i - 1][j] - 3 * P[i + 1][j] + P[i + 2][j]) * t ** 3))); } out.push(pts.at(-1)); return out; }
