// GPU totals from nvidia-smi. Per-process numbers come from the platform
// snapshot (Windows performance counters) or, on Linux, from nvidia-smi itself.
import { run } from '../util/exec.js';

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

export async function readGpus() {
  const r = await run('nvidia-smi', [`--query-gpu=${FIELDS.join(',')}`, '--format=csv,noheader,nounits'], { timeout: 8000 });
  if (!r.ok) return { ok: false, gpus: [], error: 'nvidia-smi not available' };
  const gpus = parseGpuCsv(r.stdout);
  let apps = [];
  if (process.platform !== 'win32') {
    const a = await run('nvidia-smi', ['--query-compute-apps=pid,process_name,used_memory', '--format=csv,noheader,nounits'], { timeout: 8000 });
    if (a.ok) apps = parseComputeApps(a.stdout).filter((x) => x.dedicatedMB != null);
  }
  return { ok: true, gpus, apps };
}
