// A small QR code generator (byte mode, error correction M, versions 1-10, so
// up to 213 bytes): enough for a sign-in link, and it keeps the page free of
// dependencies. qrMatrix(text) returns rows of booleans; qrSvg draws them.

// per version: error-correction bytes per block, then [blocks, data bytes] groups
const BLOCKS = [null,
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
  [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASKS = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => (r * c) % 2 + (r * c) % 3 === 0,
  (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0];

// GF(256), polynomial 0x11d
const EXP = new Uint8Array(512); const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function ecBytes(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) { const next = new Array(gen.length + 1).fill(0); gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
  const rem = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rem[i]; if (f) gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); }); }
  return rem.slice(data.length);
}

function codewords(bytes, version) {
  const [ecLen, ...groups] = BLOCKS[version]; const total = groups.reduce((n, [b, d]) => n + b * d, 0);
  const bits = []; const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  for (let i = 0; i < 4 && bits.length < total * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad);
  const blocks = []; let at = 0;
  for (const [count, len] of groups) for (let i = 0; i < count; i++) { const d = data.slice(at, at + len); at += len; blocks.push({ d, e: ecBytes(d, ecLen) }); }
  const out = []; const longest = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

const bch = (value, poly, len) => { let v = value << len; const top = poly.toString(2).length; while (v.toString(2).length >= top && v) v ^= poly << (v.toString(2).length - top); return (value << len) | v; };

function build(words, version, mask) {
  const n = version * 4 + 17; const m = Array.from({ length: n }, () => new Array(n).fill(null));
  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      if (r0 + r < 0 || r0 + r >= n || c0 + c < 0 || c0 + c >= n) continue;
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3)); m[r0 + r][c0 + c] = ring !== 2 && ring !== 4;
    }
  };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  for (const r of ALIGN[version]) for (const c of ALIGN[version]) {
    if (m[r][c] !== null) continue; // a finder is there
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) m[r + i][c + j] = Math.max(Math.abs(i), Math.abs(j)) !== 1;
  }
  for (let i = 8; i < n - 8; i++) { m[6][i] = i % 2 === 0; m[i][6] = i % 2 === 0; }
  const fmt = bch(mask, 0x537, 10) ^ 0x5412; // level M is 00, so the five bits are just the mask
  for (let i = 0; i < 15; i++) {
    const on = ((fmt >> i) & 1) === 1;
    if (i < 6) m[i][8] = on; else if (i < 8) m[i + 1][8] = on; else m[n - 15 + i][8] = on;
    if (i < 8) m[8][n - 1 - i] = on; else if (i < 9) m[8][7] = on; else m[8][14 - i] = on;
  }
  m[n - 8][8] = true;
  if (version >= 7) { const v = bch(version, 0x1f25, 12); for (let i = 0; i < 18; i++) { const on = ((v >> i) & 1) === 1; const a = Math.floor(i / 3); const b = i % 3 + n - 11; m[a][b] = on; m[b][a] = on; } }
  let i = 0; let up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let k = 0; k < n; k++) {
      const r = up ? n - 1 - k : k;
      for (const c of [col, col - 1]) {
        if (m[r][c] !== null) continue;
        const bit = i < words.length * 8 && ((words[i >> 3] >> (7 - (i & 7))) & 1) === 1; i++;
        m[r][c] = bit !== MASKS[mask](r, c);
      }
    }
    up = !up;
  }
  return m;
}

// The standard's four penalties; the mask with the lowest score is easiest to scan.
function penalty(m) {
  const n = m.length; let p = 0; let dark = 0;
  const line = (get) => {
    let run = 1; let s = get(0) ? '1' : '0';
    for (let i = 1; i <= n; i++) {
      if (i < n) s += get(i) ? '1' : '0';
      if (i < n && get(i) === get(i - 1)) run++; else { if (run >= 5) p += run - 2; run = 1; }
    }
    for (let i = 0; i + 11 <= n; i++) { const w = s.slice(i, i + 11); if (w === '10111010000' || w === '00001011101') p += 40; }
  };
  for (let a = 0; a < n; a++) { line((i) => m[a][i]); line((i) => m[i][a]); }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) dark++;
    if (r + 1 < n && c + 1 < n && m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3;
  }
  return p + Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
}

export function qrMatrix(text, { mask } = {}) {
  const bytes = new TextEncoder().encode(text);
  const version = BLOCKS.findIndex((b, v) => b && bytes.length + (v < 10 ? 2 : 3) <= b.slice(1).reduce((n, [c, d]) => n + c * d, 0));
  if (version < 1) throw new Error('too long for a QR code');
  const words = codewords(bytes, version);
  if (mask != null) return build(words, version, mask);
  return MASKS.map((_, k) => build(words, version, k)).map((m) => ({ m, p: penalty(m) })).reduce((a, b) => (b.p < a.p ? b : a)).m;
}

// Always dark on white with a quiet zone: cameras need the contrast in any theme.
export function qrSvg(text, { size = 200, label = 'QR code' } = {}) {
  const m = qrMatrix(text); const n = m.length + 8;
  const d = m.flatMap((row, r) => row.map((on, c) => (on ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('');
  const name = String(label).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<svg class="qr" role="img" aria-label="${name}" width="${size}" height="${size}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#17122b"/></svg>`;
}
