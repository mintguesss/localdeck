// Where the small words on the models go on a phone: next to the part they are
// about, never over each other, never past the edge of the picture.

// boxes { x, y, w, h } (top left corner, where each would like to be), moved apart
export function settle(boxes, W, H, gap = 4) {
  const l = boxes.map((b) => ({ ...b })); const keep = (b) => { b.x = Math.max(0, Math.min(W - b.w, b.x)); b.y = Math.max(0, Math.min(H - b.h, b.y)); }; l.forEach(keep);
  for (let n = 0; n < 60; n++) {
    let hit = false;
    for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length; k++) {
      const [a, b] = [l[i], l[k]]; const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + gap; const dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + gap; if (dx <= 0.01 || dy <= 0.01) continue; hit = true;
      const axis = dy <= dx ? 'y' : 'x'; const size = axis === 'y' ? 'h' : 'w'; const end = axis === 'y' ? H : W; const d = Math.min(dx, dy); const [p, q] = a[axis] + a[size] / 2 <= b[axis] + b[size] / 2 ? [a, b] : [b, a];
      p[axis] -= d / 2; q[axis] += d / 2; if (p[axis] < 0) { q[axis] -= p[axis]; p[axis] = 0; } if (q[axis] + q[size] > end) { p[axis] -= q[axis] + q[size] - end; q[axis] = end - q[size]; } keep(p); keep(q);
    }
    if (!hit) break;
  }
  return l;
}

// how wide each of a row of words may be, when each stands under its own model at x
export function slots(xs, W, gap = 5) {
  return xs.map((x, i) => { const l = i ? (xs[i - 1] + x) / 2 : 0; const r = i + 1 < xs.length ? (x + xs[i + 1]) / 2 : W; return Math.max(24, Math.floor(r - l - gap)); });
}

// the same row, side by side: x is the middle each one would like to have
export function row(list, W, gap = 4) {
  const l = list.map((b) => ({ ...b, x: b.x - b.w / 2 })); let at = 0; for (const b of l) { b.x = Math.max(at, b.x); at = b.x + b.w + gap; } at = W; for (const b of [...l].reverse()) { b.x = Math.min(b.x, at - b.w); at = b.x - gap; } return l;
}
