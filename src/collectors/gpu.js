// GPU totals from nvidia-smi, rocm-smi (AMD on Linux) or ioreg (Apple silicon,
// unified memory). Per-process numbers come from the platform snapshot
// (Windows performance counters) or, on Linux, from nvidia-smi itself.
import { spawn } from 'node:child_process';
import { run } from '../util/exec.js';

// nvidia-smi reports utilization at one instant, so a tick every few seconds
// misses short bursts. This keeps one nvidia-smi running in loop mode and
// averages its samples over each tick.
export class UtilSampler {
  constructor({ everyMs = 1000, keepMs = 120000 } = {}) { this.everyMs = everyMs; this.keepMs = keepMs; this.samples = new Map(); this.child = null; this.failed = false; this.buf = ''; }
  start() {
    if (this.child || this.failed) return;
    try {
      this.child = spawn('nvidia-smi', ['--query-gpu=index,utilization.gpu', '--format=csv,noheader,nounits', `--loop-ms=${Math.round(this.everyMs)}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { this.failed = true; return; }
    this.child.on('error', () => { this.failed = true; this.child = null; });
    this.child.on('exit', () => { this.child = null; });
    this.child.stdout.on('data', (d) => { this.buf += d; const lines = this.buf.split(/\r?\n/); this.buf = lines.pop(); for (const l of lines) this.add(l); });
  }
  add(line, at = Date.now()) {
    const [i, u] = line.split(',').map((x) => Number(x.trim()));
    if (!Number.isFinite(i) || !Number.isFinite(u)) return;
    const list = this.samples.get(i) || []; list.push([at, u]);
    while (list.length && list[0][0] < at - this.keepMs) list.shift();
    this.samples.set(i, list);
  }
  // { avg, peak, n } over the last windowMs, or null without samples
  stats(index, windowMs, now = Date.now()) {
    const list = (this.samples.get(index) || []).filter(([t]) => t >= now - windowMs);
    if (!list.length) return null;
    const v = list.map((x) => x[1]);
    return { avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), peak: Math.max(...v), n: v.length };
  }
  setEvery(ms) { if (ms !== this.everyMs) { this.everyMs = ms; this.stop(); this.failed = false; this.start(); } }
  stop() { try { this.child?.kill(); } catch { /* gone */ } this.child = null; }
}

// Windows without nvidia-smi (AMD, Intel, or NVIDIA without the tool): the
// snapshot reads adapters from the registry and usage from performance
// counters. Counters are keyed by adapter LUID, the registry by driver slot, so
// adapters are paired by size: the one using the most dedicated memory is the
// one with the most memory. Good enough for one discrete GPU plus an iGPU.
export function gpusFromWindowsCounters({ adapters = [], usage = [] } = {}) {
  const real = adapters.filter((a) => a.name && !/basic render|basic display|remote display|virtual/i.test(a.name)).sort((a, b) => (b.memMB || 0) - (a.memMB || 0));
  const used = [...usage].sort((a, b) => (b.dedicatedMB || 0) - (a.dedicatedMB || 0) || (b.utilPct || 0) - (a.utilPct || 0));
  return real.map((a, index) => {
    const u = used[index] || {};
    const vendor = /nvidia/i.test(a.name) ? 'nvidia' : /amd|radeon/i.test(a.name) ? 'amd' : /intel/i.test(a.name) ? 'intel' : 'other';
    return { index, vendor, name: a.name, totalMB: a.memMB || null, usedMB: u.dedicatedMB ?? null, utilPct: u.utilPct ?? null, tempC: null, powerW: null, powerLimitW: null, source: 'counters' };
  });
}

const FIELDS = ['name', 'memory.total', 'memory.used', 'utilization.gpu', 'temperature.gpu', 'power.draw', 'power.limit'];

export function parseGpuCsv(text) {
  return text.trim().split(/\r?\n/).filter(Boolean).map((line, index) => {
    const c = line.split(',').map((x) => x.trim());
    const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
    return { index, name: c[0], totalMB: num(c[1]), usedMB: num(c[2]), utilPct: num(c[3]), tempC: num(c[4]), powerW: num(c[5]), powerLimitW: num(c[6]) };
  });
}

export function parseComputeApps(text) {
  return text.trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [pid, name, mem] = line.split(',').map((x) => x.trim());
    const mb = Number(mem);
    return { pid: Number(pid), name, dedicatedMB: Number.isFinite(mb) ? mb : null };
  });
}

// rocm-smi --showproductname --showmeminfo vram --showuse --showtemp --showpower --json
export function parseRocmJson(text) {
  let d; try { d = JSON.parse(text); } catch { return []; }
  const pick = (o, re) => { const k = Object.keys(o).find((x) => re.test(x)); const n = k == null ? NaN : parseFloat(o[k]); return Number.isFinite(n) ? n : null; };
  return Object.keys(d).filter((k) => /^card\d+/.test(k)).sort().map((k, index) => {
    const c = d[k];
    const total = pick(c, /VRAM Total Memory \(B\)/i); const used = pick(c, /VRAM Total Used Memory \(B\)/i);
    return { index, vendor: 'amd', name: c['Card Series'] || c['Card series'] || c['Card SKU'] || c['Device Name'] || 'AMD GPU', totalMB: total != null ? Math.round(total / 1048576) : null, usedMB: used != null ? Math.round(used / 1048576) : null, utilPct: pick(c, /GPU use \(%\)/i), tempC: pick(c, /Temperature.*(edge|junction)/i), powerW: pick(c, /Power \(W\)/i), powerLimitW: null };
  });
}

// ioreg -r -d 1 -w 0 -c IOAccelerator: Apple silicon reports unified memory in use.
export function parseIoreg(text, memBytes) {
  const util = Number((text.match(/"Device Utilization %"=(\d+)/) || [])[1]);
  const inUse = Number((text.match(/"In use system memory"=(\d+)/) || [])[1]);
  const model = (text.match(/"model"\s*=\s*"([^"]+)"/) || [])[1];
  if (!Number.isFinite(util) && !Number.isFinite(inUse)) return [];
  // macOS lets the GPU wire about three quarters of RAM by default.
  const totalMB = memBytes ? Math.round(memBytes * 0.75 / 1048576) : null;
  return [{ index: 0, vendor: 'apple', unified: true, name: model || 'Apple GPU', totalMB, usedMB: Number.isFinite(inUse) ? Math.round(inUse / 1048576) : null, utilPct: Number.isFinite(util) ? util : null, tempC: null, powerW: null, powerLimitW: null }];
}

async function readAmd() {
  const r = await run('rocm-smi', ['--showproductname', '--showmeminfo', 'vram', '--showuse', '--showtemp', '--showpower', '--json'], { timeout: 8000 });
  const gpus = r.stdout ? parseRocmJson(r.stdout) : [];
  return gpus.length ? { ok: true, gpus, apps: [] } : null;
}

async function readApple() {
  const os = await import('node:os');
  const r = await run('ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator'], { timeout: 8000 });
  const gpus = r.ok ? parseIoreg(r.stdout, os.totalmem()) : [];
  return gpus.length ? { ok: true, gpus, apps: [] } : null;
}

export async function readGpus() {
  const r = await run('nvidia-smi', [`--query-gpu=${FIELDS.join(',')}`, '--format=csv,noheader,nounits'], { timeout: 8000 });
  if (!r.ok) {
    const alt = process.platform === 'darwin' ? await readApple() : process.platform === 'linux' ? await readAmd() : null;
    return alt || { ok: false, gpus: [], error: 'no GPU tool found (nvidia-smi, rocm-smi, ioreg)' };
  }
  const gpus = parseGpuCsv(r.stdout);
  let apps = [];
  if (process.platform !== 'win32') {
    const a = await run('nvidia-smi', ['--query-compute-apps=pid,process_name,used_memory', '--format=csv,noheader,nounits'], { timeout: 8000 });
    if (a.ok) apps = parseComputeApps(a.stdout).filter((x) => x.dedicatedMB != null);
  }
  return { ok: true, gpus, apps };
}
