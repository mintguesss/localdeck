// GPU totals from nvidia-smi, rocm-smi (AMD on Linux) or ioreg (Apple silicon,
// unified memory). Per-process numbers come from the platform snapshot
// (Windows performance counters) or, on Linux, from nvidia-smi itself.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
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
  latest(index, now = Date.now()) { const x = this.samples.get(index)?.at(-1); return x && now - x[0] < 10000 ? x[1] : null; }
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

const FIELDS = ['name', 'memory.total', 'memory.used', 'utilization.gpu', 'temperature.gpu', 'power.draw', 'power.limit', 'index', 'uuid'];

export function parseGpuCsv(text) {
  return text.trim().split(/\r?\n/).filter(Boolean).map((line, index) => {
    const c = line.split(',').map((x) => x.trim());
    const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
    return { index, name: c[0], totalMB: num(c[1]), usedMB: num(c[2]), utilPct: num(c[3]), tempC: num(c[4]), powerW: num(c[5]), powerLimitW: num(c[6]), ...(c[7] ? { index: num(c[7]) ?? index } : {}), ...(c[8] ? { uuid: c[8] } : {}) };
  });
}

// pid, process_name, used_memory, gpu_uuid (names may contain commas, so read
// from both ends). A process on two GPUs has two rows; they are added up, with
// byGpu saying how much sits where. Memory is null under Windows (WDDM).
export function parseComputeApps(text, gpus = []) {
  const byUuid = new Map(gpus.filter((g) => g.uuid).map((g) => [g.uuid, g.index]));
  const out = new Map();
  for (const line of text.trim().split(/\r?\n/).filter(Boolean)) {
    const c = line.split(',').map((x) => x.trim());
    const uuid = /^(GPU|MIG)-/.test(c.at(-1)) ? c.pop() : null;
    const pid = Number(c[0]); const mb = Number(c.at(-1)); const known = Number.isFinite(mb) && c.at(-1) !== '';
    if (!Number.isFinite(pid)) continue;
    const e = out.get(pid) || { pid, name: c.slice(1, -1).join(', '), dedicatedMB: null, gpus: [] };
    if (known) e.dedicatedMB = (e.dedicatedMB || 0) + mb;
    if (uuid && byUuid.has(uuid)) { const i = byUuid.get(uuid); if (!e.gpus.includes(i)) e.gpus.push(i); if (known) (e.byGpu ||= {})[i] = (e.byGpu[i] || 0) + mb; }
    out.set(pid, e);
  }
  return [...out.values()];
}

// Multi-GPU Windows: performance counters say how much each process uses per
// adapter LUID, nvidia-smi says which GPU a process is on but not how much.
// Processes seen on exactly one GPU vote for which LUID that GPU is; leftovers
// are paired by the closest memory total. Returns processes with byGpu.
export function luidMap(procs, gpus, apps = []) {
  const luids = new Map(); // luid -> total MB
  // Windows can report more for one program than any card has (dwm.exe after days without a restart): no hint.
  const most = Math.max(...gpus.map((g) => g.totalMB || Infinity)); const real = (mb) => (mb <= most ? mb : 0);
  for (const p of procs) for (const [l, mb] of Object.entries(p.byLuid || {})) luids.set(l, (luids.get(l) || 0) + real(mb));
  const on = new Map(apps.filter((a) => a.gpus?.length === 1).map((a) => [a.pid, a.gpus[0]]));
  const votes = [];
  const tally = new Map();
  for (const p of procs) { const g = on.get(p.pid); if (g == null) continue; for (const [l, mb] of Object.entries(p.byLuid || {})) if (real(mb) > 0) tally.set(`${l}|${g}`, (tally.get(`${l}|${g}`) || 0) + mb); }
  for (const [k, mb] of tally) { const [l, g] = k.split('|'); votes.push([l, Number(g), mb]); }
  votes.sort((a, b) => b[2] - a[2]);
  const map = new Map(); const taken = new Set();
  for (const [l, g] of votes) if (!map.has(l) && !taken.has(g)) { map.set(l, g); taken.add(g); }
  const rest = [];
  for (const [l, mb] of luids) if (!map.has(l)) for (const g of gpus) if (!taken.has(g.index)) rest.push([l, g.index, Math.abs((g.usedMB || 0) - mb)]);
  rest.sort((a, b) => a[2] - b[2]);
  for (const [l, g] of rest) if (!map.has(l) && !taken.has(g)) { map.set(l, g); taken.add(g); }
  return map;
}
export function assignDevices(procs, gpus, apps = []) {
  if (gpus.length < 2) { // built-in graphics next to the card is a second adapter: leave out what runs there
    if (!gpus.length || new Set(procs.flatMap((p) => Object.keys(p.byLuid || {}))).size < 2) return procs;
    const [card] = [...luidMap(procs, gpus, apps)].find(([, g]) => g === gpus[0].index) || []; return card ? procs.map((p) => ({ ...p, dedicatedMB: p.byLuid?.[card] || 0 })) : procs;
  }
  const map = luidMap(procs, gpus, apps);
  return procs.map((p) => {
    if (p.byGpu) return p;
    const byGpu = {};
    for (const [l, mb] of Object.entries(p.byLuid || {})) { const g = map.get(l); if (g != null && mb) byGpu[g] = (byGpu[g] || 0) + mb; }
    return { ...p, byGpu };
  });
}

// Windows: each program's share of a card, from the running totals of two looks.
// Like Task Manager, a program counts with its busiest engine (3D, copy, video,
// compute). A laptop or desktop with built-in graphics has a second adapter;
// what runs there is left out, or it would look like the big card is busy.
export class EngineShare {
  constructor() { this.prev = null; }
  // rows: "pid_12_luid_0x0_0x953E_phys_0_eng_3_engtype_Copy|<100 ns units>", at: the same clock
  add(rows, at) {
    const cur = new Map(); for (const r of rows || []) { const i = r.lastIndexOf('|'); cur.set(r.slice(0, i), Number(r.slice(i + 1))); } const prev = this.prev; if (!cur.size) return null; this.prev = { at, cur }; const dt = prev ? at - prev.at : 0; if (!(dt > 5e6)) return null;
    const out = new Map(); // luid -> pid -> %
    for (const [k, v] of cur) { const d = v - (prev.cur.get(k) ?? 0); if (!(d > 0) || (!prev.cur.has(k) && v > dt * 1.5)) continue; const m = k.match(/^pid_(\d+)_(luid_0x[0-9a-f]+_0x[0-9a-f]+)_/i); if (!m) continue; const l = m[2].toLowerCase(); if (!out.has(l)) out.set(l, new Map()); const by = out.get(l); const pid = Number(m[1]); by.set(pid, Math.max(by.get(pid) || 0, Math.min(100, d / dt * 100))); }
    return out;
  }
}

// rocm-smi --showproductname --showmeminfo vram --showuse --showtemp --showpower --json
export function parseRocmJson(text) {
  let d; try { d = JSON.parse(text); } catch { return []; }
  const pick = (o, re) => { const k = Object.keys(o).find((x) => re.test(x)); const n = k == null ? NaN : parseFloat(o[k]); return Number.isFinite(n) ? n : null; };
  return Object.keys(d).filter((k) => /^card\d+/.test(k)).sort((a, b) => parseInt(a.slice(4), 10) - parseInt(b.slice(4), 10)).map((k, index) => {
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

// Linux without rocm-smi: the amdgpu driver itself says how full and how busy a
// card is (docs.kernel.org/gpu/amdgpu). Graphics inside a processor has a small
// slice of memory of its own; next to a real card it is left out.
export function amdFromDriver({ root = '/sys/class/drm', read = (f) => fs.readFileSync(f, 'utf8').trim(), list = (d) => fs.readdirSync(d) } = {}) {
  const num = (f, by = 1) => { try { const n = Number(read(f)); return Number.isFinite(n) ? Math.round(n / by) : null; } catch { return null; } }; const word = (f) => { try { return read(f); } catch { return ''; } }; let names = []; try { names = list(root).filter((n) => /^card\d+$/.test(n)).sort((a, b) => a.slice(4) - b.slice(4)); } catch { return []; }
  const l = names.map((n) => `${root}/${n}/device`).map((d) => { let h = ''; try { h = `${d}/hwmon/${list(`${d}/hwmon`)[0]}`; } catch { /* no sensors */ } return { vendor: 'amd', name: word(`${d}/product_name`) || 'AMD GPU', totalMB: num(`${d}/mem_info_vram_total`, 1048576), usedMB: num(`${d}/mem_info_vram_used`, 1048576), utilPct: num(`${d}/gpu_busy_percent`), tempC: num(`${h}/temp1_input`, 1000), powerW: num(`${h}/power1_average`, 1e6) ?? num(`${h}/power1_input`, 1e6), powerLimitW: num(`${h}/power1_cap`, 1e6) }; }).filter((g) => g.totalMB);
  const big = l.filter((g) => g.totalMB >= 3000); return (big.length ? big : l).map((g, index) => ({ index, ...g }));
}

async function readAmd() {
  const r = await run('rocm-smi', ['--showproductname', '--showmeminfo', 'vram', '--showuse', '--showtemp', '--showpower', '--json'], { timeout: 8000 });
  const gpus = r.stdout ? parseRocmJson(r.stdout) : [];
  if (!gpus.length) gpus.push(...amdFromDriver()); return gpus.length ? { ok: true, gpus, apps: [] } : null;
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
  if (process.platform !== 'win32' || gpus.length > 1) {
    const a = await run('nvidia-smi', ['--query-compute-apps=pid,process_name,used_memory,gpu_uuid', '--format=csv,noheader,nounits'], { timeout: 8000 });
    if (a.ok) apps = parseComputeApps(a.stdout, gpus);
    if (process.platform !== 'win32') apps = apps.filter((x) => x.dedicatedMB != null);
  }
  for (const g of gpus) delete g.uuid; // only needed for the mapping above
  return { ok: true, gpus, apps };
}
