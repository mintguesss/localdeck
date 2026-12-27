// Where things go in the pictures on the pages: numbers in, numbers out, no page
// code, so each layout can be tested. Every page has a picture of its own kind.

// Rectangles that share an area by size, as square as they can be. items: [{ n, … }]
export function treemap(items, W, H) {
  const l = items.filter((x) => x.n > 0).sort((a, b) => b.n - a.n); const sum = l.reduce((a, x) => a + x.n, 0); const out = []; if (!sum || !(W > 0) || !(H > 0)) return out;
  const k = W * H / sum; let [x, y, w, h] = [0, 0, W, H]; let i = 0;
  while (i < l.length) {
    const side = Math.max(1e-6, Math.min(w, h)); const row = []; let area = 0; let worst = Infinity;
    while (i + row.length < l.length) { const a = l[i + row.length].n * k; const thick = (area + a) / side; const bad = Math.max(...[...row, a].map((v) => { const len = v / thick; return Math.max(len / thick, thick / len); })); if (bad > worst) break; worst = bad; area += a; row.push(a); }
    const thick = area / side; let p = 0; row.forEach((a, j) => { const len = a / thick; out.push({ ...l[i + j], ...(w >= h ? { x, y: y + p, w: thick, h: len } : { x: x + p, y, w: len, h: thick }) }); p += len; });
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; } i += row.length;
  }
  return out;
}

// Circles by size, packed around the biggest, then scaled into W × H: tried in bands of several heights, the one that lets them be biggest wins. A small one still gets `min` of the biggest radius.
export function bubbles(items, W, H, { gap = 0.05, min = 0.2, most = 0.46 } = {}) {
  const l = items.filter((x) => x.n > 0).sort((a, b) => b.n - a.n); if (!l.length) return []; let best = null;
  for (const tall of [1.02, 1.15, 1.3, 1.5, 1.8, 2.2, 99]) { const r = pack(l, W / H, tall, gap, min); if (!r) continue; const box = (f, s) => f(...r.map((c) => c[s] + (f === Math.min ? -c.r : c.r))); const [x0, x1, y0, y1] = [box(Math.min, 'x'), box(Math.max, 'x'), box(Math.min, 'y'), box(Math.max, 'y')]; const k = Math.min(W / (x1 - x0), H / (y1 - y0), Math.min(W, H) * most); if (!best || k > best.k * 1.02) best = { r, k, x: (x0 + x1) / 2, y: (y0 + y1) / 2 }; }
  return best.r.map((c) => ({ ...c, r: c.r * best.k, x: W / 2 + (c.x - best.x) * best.k, y: H / 2 + (c.y - best.y) * best.k }));
}
function pack(l, shape, tall, gap, min) {
  const top = Math.sqrt(l[0].n); const wide = Math.max(0.5, Math.min(4, shape)); const done = [];
  for (const it of l) {
    const r = Math.max(min, Math.sqrt(it.n) / top); if (!done.length) { done.push({ ...it, r, x: 0, y: 0 }); continue; } let best = null;
    // beside one, touching two, or touching one and the edge of the band
    const edge = (a, y) => { const s = (a.r + r + gap) ** 2 - (y - a.y) ** 2; return s < 0 ? [] : [[a.x + Math.sqrt(s), y], [a.x - Math.sqrt(s), y]]; };
    const spots = done.flatMap((a, i) => [...edge(a, a.y), ...edge(a, tall - r), ...edge(a, r - tall), ...done.slice(i + 1).flatMap((b) => beside(a, b, r + gap))]);
    for (const [x, y] of spots) { if (Math.abs(y) + r > tall + 1e-6 || done.some((d) => Math.hypot(d.x - x, d.y - y) < d.r + r + gap * 0.98)) continue; const far = Math.hypot(x / wide, y); if (!best || far < best.far) best = { x, y, far }; }
    if (!best) return null; done.push({ ...it, r, x: best.x, y: best.y });
  }
  return done;
}
// the two places where a circle of radius r (gap included) touches both a and b
function beside(a, b, r) {
  const d = Math.hypot(b.x - a.x, b.y - a.y); const [p, q] = [a.r + r, b.r + r]; if (d > p + q || !d) return []; const m = (p * p - q * q + d * d) / (2 * d); const h2 = p * p - m * m; if (h2 < 0) return []; const h = Math.sqrt(h2); const [ux, uy] = [(b.x - a.x) / d, (b.y - a.y) / d];
  return [[a.x + ux * m - uy * h, a.y + uy * m + ux * h], [a.x + ux * m + uy * h, a.y + uy * m - ux * h]];
}

// One project on several computers, as stops on a line of commits: what is on
// GitHub is 0, older copies stand before it, work not pushed yet after it.
// -> { stops: [{ at, hub, on }], gaps: [number of commits between a stop and the next] }
export function stops(on) {
  const by = new Map([[0, []]]); for (const x of on) { const at = x.behind ? -x.behind : x.ahead || 0; if (!by.has(at)) by.set(at, []); by.get(at).push(x); }
  const l = [...by].sort((a, b) => a[0] - b[0]).map(([at, xs]) => ({ at, hub: at === 0, on: xs })); return { stops: l, gaps: l.slice(1).map((s, i) => s.at - l[i].at) };
}

// Amounts laid out as equal cells: each one gets at least one cell, and all of them together never more than there are.
export function cells(parts, total, n) {
  const l = parts.filter((p) => p.n > 0); const size = total / n; const out = []; let left = n; const used = Math.min(total, l.reduce((a, p) => a + p.n, 0)); const all = Math.max(l.length, Math.round(used / size));
  const want = l.map((p) => Math.max(1, Math.round(p.n / size))); let over = want.reduce((a, b) => a + b, 0) - Math.min(n, all); while (over > 0) { const i = want.indexOf(Math.max(...want)); if (want[i] <= 1) break; want[i]--; over--; }
  l.forEach((p, i) => { for (let k = 0; k < want[i] && left > 0; k++) { out.push(p); left--; } }); while (left-- > 0) out.push(null); return out;
}

// Hours of a service (1 up, 0 down, in between: part of it; null: not measured) as pieces of a line.
export function lanes(hours) {
  const out = []; const kind = (v) => (v == null ? 'none' : v >= 0.98 ? 'up' : v <= 0.02 ? 'down' : 'part');
  hours.forEach((v, i) => { const k = kind(v); const last = out.at(-1); if (last?.k === k && k !== 'part') last.n++; else out.push({ k, i, n: 1, v }); }); return out;
}

// Rows of hills, one behind the other: a closed path for each row of numbers, in a box w × h
export function hill(nums, w, h, max) {
  const top = Math.max(1, max ?? Math.max(...nums)); const n = nums.length; if (n < 2) return ''; const p = nums.map((v, i) => [i / (n - 1) * w, h - Math.min(1, v / top) * h]); let d = `M0 ${h}L${p[0].map((v) => v.toFixed(1)).join(' ')}`;
  for (let i = 1; i < n; i++) { const [a, b] = [p[i - 1], p[i]]; const m = (a[0] + b[0]) / 2; d += `C${m.toFixed(1)} ${a[1].toFixed(1)} ${m.toFixed(1)} ${b[1].toFixed(1)} ${b[0].toFixed(1)} ${b[1].toFixed(1)}`; } return `${d}L${w} ${h}Z`;
}

// ---------- how far something with steps has come ----------
// 0 to 1. plan: how many seconds each step usually takes. The steps before n are
// over; step n moves on slower and slower and never reaches its end by itself.
export function howFar(plan, n, inStep) { const sum = (l) => l.reduce((a, v) => a + v, 0); if (n > plan.length) return 1; const now = plan[n - 1]; return (sum(plan.slice(0, n - 1)) + now * Math.min(0.97, 1 - Math.exp(-1.5 * inStep / now))) / sum(plan); }
