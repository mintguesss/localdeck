// How the machine itself was doing over the last weeks: processor, temperatures
// and network, one line per minute and one file per day, next to the VRAM and
// memory history. Rows: { t, c: avg %, C: peak %, b: { program: avg % },
// d, s: bytes received and sent, D, S: the fastest second of each,
// g: { gpu: [avg °C, peak °C] }, k: [avg, peak] of the processor's temperature }.
import fs from 'node:fs';
import { UsageLog } from '../gpu/usage.js';

const MIN = 60000; const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null); const r1 = (n) => Math.round(n * 10) / 10;

export class VitalsLog extends UsageLog {
  constructor(o) { super({ ...o, name: 'vitals' }); }
  add({ t, cpu = null, by = [], net = null, gpus = [], cpuC = null }) {
    const m = Math.floor(t / MIN) * MIN; let b = this.open.get(0); if (b && b.t !== m) { this.write(b); b = null; }
    if (!b) { b = { t: m, i: 0, cpu: [], by: {}, d: 0, s: 0, D: 0, S: 0, net: false, g: {}, k: [] }; this.open.set(0, b); }
    if (cpu != null) { b.cpu.push(cpu); for (const x of by.slice(0, 3)) b.by[x.name] = (b.by[x.name] || 0) + x.pct; }
    if (net) { b.net = true; b.d += net.down; b.s += net.up; b.D = Math.max(b.D, net.downPs); b.S = Math.max(b.S, net.upPs); }
    for (const g of gpus) if (g.tempC != null) (b.g[g.index] ||= []).push(g.tempC); if (cpuC != null) b.k.push(cpuC);
  }
  row(b) {
    const two = (l) => [Math.round(avg(l)), Math.round(Math.max(...l))]; const by = Object.entries(b.by).map(([n, v]) => [n, r1(v / b.cpu.length)]).filter(([, v]) => v >= 1).sort((x, y) => y[1] - x[1]).slice(0, 3);
    return { t: b.t, i: 0, ...(b.cpu.length ? { c: Math.round(avg(b.cpu)), C: Math.max(...b.cpu), ...(by.length ? { b: Object.fromEntries(by) } : {}) } : {}), ...(b.net ? { d: Math.round(b.d), s: Math.round(b.s), D: Math.round(b.D), S: Math.round(b.S) } : {}), ...(Object.keys(b.g).length ? { g: Object.fromEntries(Object.entries(b.g).map(([i, l]) => [i, two(l)])) } : {}), ...(b.k.length ? { k: two(b.k) } : {}) };
  }
  // two rows for one minute, around a restart
  join(p, r) { const most = (k) => (p[k] == null && r[k] == null ? {} : { [k]: Math.max(p[k] || 0, r[k] || 0) }); const sum = (k) => (p[k] == null && r[k] == null ? {} : { [k]: (p[k] || 0) + (r[k] || 0) }); return { ...p, ...r, ...(p.c != null && r.c != null ? { c: Math.round((p.c + r.c) / 2) } : {}), ...most('C'), ...most('D'), ...most('S'), ...sum('d'), ...sum('s') }; }
}

// Counters that only grow, one pair per network card: what came and went since
// the last look. A card that is new or started over counts from its next look.
export class NetRate {
  add(list, at) {
    const prev = this.prev; this.prev = { at, by: new Map((list || []).map((x) => [x.id, x])) }; if (!list || !prev || !prev.by.size) return null; const sec = (at - prev.at) / 1000; if (!(sec >= 0.5) || sec > 900) return null;
    let down = 0; let up = 0; for (const x of list) { const p = prev.by.get(x.id); if (p && x.rx >= p.rx && x.tx >= p.tx) { down += x.rx - p.rx; up += x.tx - p.tx; } }
    return { down, up, downPs: down / sec, upPs: up / sec };
  }
}

// ---------- the report (pure; days and hours are local time) ----------
export function vitalsReport(rows, { from, to, points = 200 } = {}) {
  const step = Math.max(1, Math.ceil((to - from) / points / MIN)) * MIN; if (!rows.length) return { from, to, stepMs: step, minutes: 0, series: [], cpu: null, temp: [], net: null };
  const buckets = new Map(); const days = new Map(); const hours = new Map(); const temp = new Map(); let down = 0; let up = 0; let wired = false; const cpu = []; let most = null;
  const hot = (id, v, r) => { const x = temp.get(id) || { id, sum: 0, n: 0, max: 0, at: 0 }; x.sum += v[0]; x.n++; if (v[1] > x.max) { x.max = v[1]; x.at = r.t; } temp.set(id, x); };
  for (const r of rows) {
    const k = Math.floor(r.t / step) * step; const b = buckets.get(k) || { t: k, n: 0, c: [], C: 0, d: 0, s: 0, net: 0, g: {}, k: [] }; b.n++; buckets.set(k, b);
    if (r.c != null) { b.c.push(r.c); b.C = Math.max(b.C, r.C); cpu.push(r.c); const h = Math.floor(r.t / 3600000); const o = hours.get(h) || { sum: 0, n: 0, by: {} }; o.sum += r.c; o.n++; for (const [n, v] of Object.entries(r.b || {})) o.by[n] = (o.by[n] || 0) + v; hours.set(h, o); if (!most || r.C > most.pct) most = { pct: r.C, at: r.t }; }
    if (r.d != null) { wired = true; b.d += r.d; b.s += r.s; b.net++; down += r.d; up += r.s; const d = new Date(r.t); const key = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); const x = days.get(key) || { t: key, down: 0, up: 0 }; x.down += r.d; x.up += r.s; days.set(key, x); }
    for (const [i, v] of Object.entries(r.g || {})) { (b.g[i] ||= []).push(v); hot(i, v, r); } if (r.k) { b.k.push(r.k); hot('cpu', r.k, r); }
  }
  const two = (l) => [Math.round(avg(l.map((v) => v[0]))), Math.max(...l.map((v) => v[1]))];
  const series = [...buckets.values()].map((b) => ({ t: b.t, ...(b.c.length ? { c: Math.round(avg(b.c)), C: b.C } : {}), ...(b.net ? { d: Math.round(b.d / b.net / 60), u: Math.round(b.s / b.net / 60) } : {}), ...(Object.keys(b.g).length ? { g: Object.fromEntries(Object.entries(b.g).map(([i, l]) => [i, two(l)])) } : {}), ...(b.k.length ? { k: two(b.k) } : {}) }));
  // the hour that was busiest on average, and who it was; a few minutes don't make an hour
  const busy = [...hours].filter(([, o]) => o.n >= 15).sort((a, b) => b[1].sum / b[1].n - a[1].sum / a[1].n)[0]; const who = busy && Object.entries(busy[1].by).sort((a, b) => b[1] - a[1])[0];
  return {
    from, to, stepMs: step, minutes: rows.length, coveragePct: Math.min(100, Math.round(rows.length * MIN / Math.max(MIN, to - from) * 100)), series,
    cpu: cpu.length ? { avg: Math.round(avg(cpu)), most, busy: busy ? { t: busy[0] * 3600000, pct: Math.round(busy[1].sum / busy[1].n), who: who && who[1] / busy[1].n >= 3 ? { name: who[0], pct: Math.round(who[1] / busy[1].n) } : null } : null } : null,
    temp: [...temp.values()].map((x) => ({ id: x.id, avg: Math.round(x.sum / x.n), max: x.max, at: x.at })).sort((a, b) => (a.id === 'cpu') - (b.id === 'cpu') || a.id - b.id),
    net: wired ? { down, up, days: [...days.values()].sort((a, b) => a.t - b.t) } : null,
  };
}
export function vitalsCsv(rows) {
  const g = [...new Set(rows.flatMap((r) => Object.keys(r.g || {})))].sort(); const head = ['time', 'cpu_pct', 'cpu_peak_pct', 'received_bytes', 'sent_bytes', ...g.flatMap((i) => [`gpu${i}_c`, `gpu${i}_peak_c`]), 'cpu_c', 'cpu_peak_c'];
  return `${[head, ...rows.map((r) => [new Date(r.t).toISOString(), r.c, r.C, r.d, r.s, ...g.flatMap((i) => r.g?.[i] || ['', '']), ...(r.k || ['', ''])])].map((l) => l.map((v) => v ?? '').join(',')).join('\n')}\n`;
}

// ---------- the processor's temperature ----------
// Linux tells anybody (hwmon). Windows and macOS keep it from ordinary programs,
// and the board sensor Windows does show is not the processor. On Windows it is
// read from LibreHardwareMonitor when its owner has switched on the web server.
export function linuxCpuC({ root = '/sys/class/hwmon', zones = '/sys/class/thermal', read = (f) => fs.readFileSync(f, 'utf8').trim(), list = (d) => fs.readdirSync(d) } = {}) {
  const get = (f) => { try { const n = Number(read(f)); return n > 1000 && n < 130000 ? Math.round(n / 1000) : null; } catch { return null; } }; const names = (d) => { try { return list(d); } catch { return []; } }; const word = (f) => { try { return read(f); } catch { return ''; } };
  for (const d of names(root)) if (/^(coretemp|k10temp|zenpower|cpu[_-]thermal|cpu)$/.test(word(`${root}/${d}/name`))) { const v = get(`${root}/${d}/temp1_input`); if (v != null) return v; }
  for (const d of names(zones).filter((x) => x.startsWith('thermal_zone'))) if (/^(x86_pkg_temp|cpu[_-]?thermal|soc[_-]thermal|cpu-0-0)/.test(word(`${zones}/${d}/type`))) { const v = get(`${zones}/${d}/temp`); if (v != null) return v; }
  return null;
}
export function hardwareMonitorCpuC(tree) {
  const seen = []; const walk = (n, cpu) => { if (!n || typeof n !== 'object') return; const here = cpu || /^\/(intel|amd)?cpu\//i.test(n.HardwareId || '') || /images_icon\/cpu/i.test(n.ImageURL || ''); if (here && (n.Type === 'Temperature' || /°C/.test(n.Value || ''))) { const v = parseFloat(String(n.Value).replace(',', '.')); if (v > 0 && v < 130) seen.push([String(n.Text), v]); } for (const c of n.Children || []) walk(c, here); };
  walk(tree, false); const pick = seen.find(([n]) => /package|tctl|tdie/i.test(n)) || seen.find(([n]) => /core max/i.test(n)) || seen.find(([n]) => /average/i.test(n)); return pick ? Math.round(pick[1]) : null;
}
export class HardwareMonitor {
  constructor({ url = 'http://127.0.0.1:8085/data.json', get = fetch, now = Date.now } = {}) { Object.assign(this, { url, get, now }); this.next = 0; }
  async read() {
    if (this.now() < this.next) return null;
    try { const r = await this.get(this.url, { signal: AbortSignal.timeout(1500) }); const v = r.ok ? hardwareMonitorCpuC(await r.json()) : null; if (v == null) this.next = this.now() + 600000; return v; } catch { this.next = this.now() + 600000; return null; } // not there: ask again in ten minutes
  }
}
