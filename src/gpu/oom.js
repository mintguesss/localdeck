// Out-of-memory post-mortems. The hub follows each service's log; when a line
// says the GPU ran out, it keeps what was on the card at that moment and works
// out what to change. Programs without a log can report one themselves with
// POST /api/gpu/oom.
import fs from 'node:fs';

const OOM = /CUDA out of memory|CUDA error: out of memory|CUDA_ERROR_OUT_OF_MEMORY|OutOfMemoryError|CUBLAS_STATUS_ALLOC_FAILED|cudaMalloc[^\n]*(fail|out of memory)|HIP out of memory|MPS backend out of memory|ErrorOutOfDeviceMemory|unable to allocate (CUDA|ROCm|Vulkan|Metal)\S* buffer|failed to allocate (CUDA|ROCm|Vulkan|Metal)\S* buffer|(GPU|VRAM|device memory)[^\n]{0,40}out of memory|RESOURCE_EXHAUSTED[^\n]*alloc/i;
const JAVA = /java\.lang\.OutOfMemoryError/; // heap, not VRAM

export function isOomLine(line) { return OOM.test(line) && !JAVA.test(line); }

export function triedMB(text) {
  const m = String(text).match(/tried to allocate\s+([\d.]+)\s*([KMG])i?B/i) || String(text).match(/buffer of size\s+([\d.]+)\s*([KMG])i?B/i);
  if (m) return Math.round(Number(m[1]) * { K: 1 / 1024, M: 1, G: 1024 }[m[2].toUpperCase()]);
  const b = String(text).match(/buffer of size\s+(\d{6,})\b/i);
  return b ? Math.round(Number(b[1]) / 1048576) : null;
}

// Follows a set of log files. The first look starts at the end: old errors stay
// old. Handles rotation, half-written lines and PowerShell's UTF-16 logs.
export class LogTail {
  constructor({ maxBytes = 512 * 1024 } = {}) { this.pos = new Map(); this.maxBytes = maxBytes; }
  read(file) {
    let fd;
    try {
      const size = fs.statSync(file).size;
      let from = this.pos.get(file);
      if (from == null) { this.pos.set(file, size); return []; }
      if (size < from) from = 0; // rotated or truncated
      if (size === from) { this.pos.set(file, size); return []; }
      let start = from; if (size - start > this.maxBytes) { start = size - this.maxBytes; start -= start % 2; }
      fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(size - start); const n = fs.readSync(fd, buf, 0, buf.length, start);
      const got = buf.subarray(0, n);
      let zeros = 0; const look = Math.min(got.length, 400); for (let i = 1; i < look; i += 2) if (got[i] === 0) zeros++;
      const wide = zeros > look / 4;
      const nl = wide ? got.lastIndexOf(Buffer.from([10, 0])) : got.lastIndexOf(10);
      if (nl < 0) { if (got.length >= this.maxBytes) this.pos.set(file, start + n); return []; }
      const end = nl + (wide ? 2 : 1);
      this.pos.set(file, start + end);
      return got.subarray(0, end).toString(wide ? 'utf16le' : 'utf8').replace(/\u0000/g, '').split(/\r?\n/).filter(Boolean);
    } catch { return []; } finally { if (fd != null) try { fs.closeSync(fd); } catch { /* gone */ } }
  }
}

const up100 = (mb) => Math.ceil(Math.round(mb) / 100) * 100;

// What to change so it doesn't happen again. Each item is { code, ...params };
// the UI turns codes into sentences. apply: a change LocalDeck can make itself.
export function adviseOom({ service, services, holders = {}, totalMB, safetyMB = 600, tried, asked = false, defaultPriority = 30 }) {
  const out = []; const g = service?.gpu;
  const prio = g?.priority ?? defaultPriority; // a program LocalDeck doesn't manage competes at the default
  const mine = service ? holders[service.id] || 0 : 0;
  const need = mine + (tried || 0);
  if (service && totalMB && need > totalMB - safetyMB) out.push({ code: 'too-big', needMB: need, totalMB });
  if (service && !g) out.push({ code: 'not-managed', peakMB: up100(Math.max(need, 1000) * 1.1) });
  if (g && need > (g.peakMB || 0)) out.push({ code: 'peak-too-low', from: g.peakMB || 0, to: Math.min(up100(need * 1.1), totalMB || Infinity), apply: true });
  const others = Object.entries(holders).filter(([id, mb]) => id !== service?.id && id !== '_other' && mb > 300).map(([id, mb]) => ({ id, mb, svc: services.find((s) => s.id === id) })).sort((a, b) => b.mb - a.mb);
  for (const o of others) {
    const op = o.svc?.gpu?.priority ?? 0;
    if (op >= prio) out.push({ code: 'held-above', id: o.id, mb: o.mb });
    else if ((o.svc?.gpu?.preempt || 'none') === 'none') out.push({ code: 'cannot-unload', id: o.id, mb: o.mb });
    else out.push({ code: 'could-unload', id: o.id, mb: o.mb });
  }
  // the scheduler only makes room for work it knows about
  if ((g || !service) && !asked && others.some((o) => (o.svc?.gpu?.priority ?? 0) < prio && (o.svc?.gpu?.preempt || 'none') !== 'none')) out.push({ code: 'did-not-ask' });
  if ((holders._other || 0) > 1500) out.push({ code: 'other-programs', mb: holders._other });
  if (!out.length) out.push({ code: 'unknown' });
  return out;
}
