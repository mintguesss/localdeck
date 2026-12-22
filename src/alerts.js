// Alert rules evaluated every tick. An alert fires when its condition holds
// for `after` consecutive ticks and resolves when it clears; notifiers only
// hear about transitions, so nothing repeats every 8 seconds.
export function evaluate({ gpu, statuses, services, disks, exposure, spillMB = 1500, highWatermark = 0.92, diskMinPct = 8, diskMinGB = 15 }) {
  const out = [];
  if (gpu && gpu.totalMB) {
    const ratio = gpu.usedMB / gpu.totalMB;
    if (ratio >= highWatermark) out.push({ key: 'vram-high', level: 'warn', title: 'VRAM almost full', body: `${gpu.usedMB} / ${gpu.totalMB} MB (${Math.round(ratio * 100)}%)`, tk: 'al_vram_high' });
  }
  for (const s of services) {
    const st = statuses[s.id]; if (!st) continue;
    if (!s.optional && !st.up) out.push({ key: `down-${s.id}`, level: 'error', after: 2, title: `${s.name || s.id} is down`, body: st.ports.filter((p) => !p.up).map((p) => `port ${p.port} not listening`).join(', ') || 'no process', tk: 'al_down', bk: st.ports.some((p) => !p.up) ? 'al_down_port' : 'al_down_proc', v: { x: s.name || s.id, p: st.ports.filter((p) => !p.up).map((p) => p.port).join(', ') } });
    if (st.up && s.health && st.health && !st.health.ok) out.push({ key: `unhealthy-${s.id}`, level: 'warn', after: 2, title: `${s.name || s.id} health check fails`, body: st.health.error || `HTTP ${st.health.status}`, tk: 'al_unhealthy', v: { x: s.name || s.id } });
    if (st.sharedMB > spillMB && gpu && gpu.usedMB / gpu.totalMB > 0.85) out.push({ key: `spill-${s.id}`, level: 'warn', title: `${s.name || s.id} is spilling into system RAM`, body: `${st.sharedMB} MB of shared GPU memory; it will run slowly`, tk: 'al_spill', bk: 'al_spill_b', v: { x: s.name || s.id, n: st.sharedMB } });
  }
  for (const d of disks || []) {
    const total = d.usedGB + d.freeGB; if (!total) continue;
    if (d.freeGB / total * 100 < diskMinPct || d.freeGB < diskMinGB) out.push({ key: `disk-${d.name}`, level: 'warn', title: `Disk ${d.name}: low on space`, body: `${d.freeGB} GB free of ${Math.round(total)} GB`, tk: 'al_disk', bk: 'al_disk_b', v: { x: d.name, n: d.freeGB, m: Math.round(total) } });
  }
  for (const e of exposure || []) if (e.level !== 'info') out.push({ key: `rule-${e.key}`, level: e.level, title: 'Port / exposure rule', body: e.text, tk: 'al_rule' });
  return out;
}

export class AlertBook {
  constructor({ onChange = () => {} } = {}) { this.active = new Map(); this.pending = new Map(); this.history = []; this.onChange = onChange; }
  update(current, now = new Date()) {
    const seen = new Set();
    for (const a of current) {
      seen.add(a.key);
      if (this.active.has(a.key)) { Object.assign(this.active.get(a.key), { body: a.body, bk: a.bk, v: a.v, lastSeen: now.toISOString() }); continue; }
      const n = (this.pending.get(a.key) || 0) + 1; this.pending.set(a.key, n);
      if (n >= (a.after || 1)) {
        const entry = { ...a, since: now.toISOString(), lastSeen: now.toISOString() };
        this.active.set(a.key, entry); this.pending.delete(a.key);
        this.push({ ...entry, state: 'fired', at: now.toISOString() });
        this.onChange({ ...entry, state: 'fired' });
      }
    }
    for (const key of [...this.pending.keys()]) if (!seen.has(key)) this.pending.delete(key);
    for (const [key, a] of [...this.active]) {
      if (seen.has(key)) continue;
      this.active.delete(key);
      this.push({ ...a, state: 'resolved', at: now.toISOString() });
      if (!a.once) this.onChange({ ...a, state: 'resolved' }); // once: an event, nothing to recover from
    }
  }
  push(e) { this.history.unshift(e); this.history.length = Math.min(this.history.length, 300); }
  list() { return [...this.active.values()]; }
}
