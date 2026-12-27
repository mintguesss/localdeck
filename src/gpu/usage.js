// VRAM history on disk: one line per minute and GPU, one file per day, so
// trends survive restarts. Rows: { t, i: gpu, u: avg used MB, p: peak MB,
// n: total MB, x: avg utilization %, o: { service: avg MB }, q: { service: peak MB } }.
import fs from 'node:fs';
import path from 'node:path';

const MIN = 60000;
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export class UsageLog {
  constructor({ stateDir, keepDays = 30, name = 'vram' }) { this.dir = path.join(stateDir, name); this.keepDays = keepDays; this.open = new Map(); this.pruned = null; }

  add({ t, index = 0, used, total, util, owners = {} }) {
    const m = Math.floor(t / MIN) * MIN;
    let b = this.open.get(index);
    if (b && b.t !== m) { this.write(b); b = null; }
    if (!b) { b = { t: m, i: index, total, n: 0, used: 0, peak: 0, util: 0, un: 0, own: {}, top: {} }; this.open.set(index, b); }
    b.n++; b.used += used || 0; b.peak = Math.max(b.peak, used || 0); b.total = total;
    if (util != null) { b.util += util; b.un++; }
    for (const [id, mb] of Object.entries(owners)) { b.own[id] = (b.own[id] || 0) + mb; b.top[id] = Math.max(b.top[id] || 0, mb); }
  }

  row(b) {
    const o = Object.fromEntries(Object.entries(b.own).map(([k, v]) => [k, Math.round(v / b.n)]));
    return { t: b.t, i: b.i, u: Math.round(b.used / b.n), p: b.peak, n: b.total, x: b.un ? Math.round(b.util / b.un) : null, o, q: b.top };
  }

  write(b) {
    try {
      if (this.batch) { const k = dayKey(b.t); this.batch.set(k, (this.batch.get(k) || '') + JSON.stringify(this.row(b)) + '\n'); return; }
      fs.mkdirSync(this.dir, { recursive: true });
      fs.appendFileSync(path.join(this.dir, `${dayKey(b.t)}.jsonl`), JSON.stringify(this.row(b)) + '\n');
      this.prune(b.t);
    } catch { /* history is best effort */ }
  }

  flush() { for (const b of this.open.values()) this.write(b); this.open.clear(); }

  // Many rows at once (the demo's made-up month): one write per day file.
  bulk(fn) {
    this.batch = new Map(); fn(); this.flush(); const files = this.batch; this.batch = null;
    fs.mkdirSync(this.dir, { recursive: true });
    for (const [k, text] of files) fs.appendFileSync(path.join(this.dir, `${k}.jsonl`), text);
  }

  prune(now) {
    const today = dayKey(now); if (this.pruned === today) return; this.pruned = today;
    const oldest = dayKey(now - this.keepDays * 86400000);
    for (const f of this.files()) if (f.slice(0, 10) < oldest) fs.rmSync(path.join(this.dir, f), { force: true });
  }

  files() { try { return fs.readdirSync(this.dir).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort(); } catch { return []; } }

  join(p, r) { return { ...r, u: Math.round((p.u + r.u) / 2), p: Math.max(p.p, r.p), q: maxOf(p.q, r.q) }; }

  // Rows between from and to, oldest first, the still-open minute included.
  read(from, to = Date.now(), index = null) {
    const out = [];
    for (const f of this.files()) {
      if (f.slice(0, 10) < dayKey(from) || f.slice(0, 10) > dayKey(to)) continue;
      for (const line of fs.readFileSync(path.join(this.dir, f), 'utf8').split('\n')) {
        if (!line) continue;
        let r; try { r = JSON.parse(line); } catch { continue; } // a line cut off by a power loss
        if (r.t >= from - MIN && r.t <= to && (index == null || r.i === index)) out.push(r);
      }
    }
    for (const b of this.open.values()) if (b.t >= from - MIN && b.t <= to && (index == null || b.i === index)) out.push(this.row(b));
    // a restart within one minute leaves two rows for it: keep the fuller picture
    const seen = new Map();
    for (const r of out) { const k = `${r.t}|${r.i}`; const p = seen.get(k); seen.set(k, p ? this.join(p, r) : r); }
    return [...seen.values()].sort((a, b) => a.t - b.t);
  }
}

const maxOf = (a = {}, b = {}) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = Math.max(o[k] || 0, v); return o; };

// Turn rows into a report. Pure, so it can be tested; hours are local time.
export function usageReport(rows, { from, to, points = 180 } = {}) {
  if (!rows.length) return { from, to, minutes: 0, owners: [], heat: [], series: [], peak: null };
  const total = rows.at(-1).n;
  const owners = new Map(); let sum = 0; let util = 0; let un = 0; let peak = rows[0]; let high = 0;
  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => [0, 0, 0])); // sum %, n, max %
  for (const r of rows) {
    sum += r.u; if (r.x != null) { util += r.x; un++; }
    if (r.p > peak.p) peak = r;
    if (r.n && r.p / r.n >= 0.92) high++;
    const d = new Date(r.t); const c = heat[d.getDay()][d.getHours()]; const pct = r.n ? r.u / r.n * 100 : 0;
    c[0] += pct; c[1]++; c[2] = Math.max(c[2], r.n ? r.p / r.n * 100 : 0);
    for (const [id, mb] of Object.entries(r.o || {})) {
      const o = owners.get(id) || { id, mbMin: 0, activeMin: 0, peakMB: 0 };
      o.mbMin += mb; if (mb > 64) o.activeMin++; o.peakMB = Math.max(o.peakMB, r.q?.[id] ?? mb);
      owners.set(id, o);
    }
  }
  const all = [...owners.values()].reduce((a, o) => a + o.mbMin, 0) || 1;
  const list = [...owners.values()].map((o) => ({ id: o.id, gbHours: Math.round(o.mbMin / 1024 / 60 * 10) / 10, avgMB: Math.round(o.mbMin / rows.length), peakMB: o.peakMB, activeHours: Math.round(o.activeMin / 6) / 10, sharePct: Math.round(o.mbMin / all * 1000) / 10 })).sort((a, b) => b.gbHours - a.gbHours || b.peakMB - a.peakMB);
  // downsample; a gap (LocalDeck or the machine was off) stays a gap
  const step = Math.max(1, Math.ceil(((to ?? rows.at(-1).t) - (from ?? rows[0].t)) / points / MIN)) * MIN;
  const buckets = new Map();
  for (const r of rows) {
    const k = Math.floor(r.t / step) * step; const b = buckets.get(k) || { t: k, n: 0, used: 0, peak: 0, total: r.n, owners: {} };
    b.n++; b.used += r.u; b.peak = Math.max(b.peak, r.p); for (const [id, mb] of Object.entries(r.o || {})) b.owners[id] = (b.owners[id] || 0) + mb;
    buckets.set(k, b);
  }
  const series = [...buckets.values()].map((b) => ({ t: b.t, used: Math.round(b.used / b.n), peak: b.peak, total: b.total, owners: Object.fromEntries(Object.entries(b.owners).map(([k, v]) => [k, Math.round(v / b.n)])) }));
  const slots = heat.flatMap((row, d) => row.map((c, h) => ({ day: d, hour: h, n: c[1], pct: c[1] ? Math.round(c[0] / c[1]) : null, peakPct: c[1] ? Math.round(c[2]) : null })));
  // a few minutes don't make an hour "busy"; only fall back to them when there is nothing longer
  const ranked = slots.filter((x) => x.pct != null).sort((a, b) => b.pct - a.pct || b.peakPct - a.peakPct);
  const busiest = ranked.find((x) => x.n >= 15) || ranked[0] || null;
  return {
    from, to, stepMs: step, minutes: rows.length, coveragePct: from != null && to != null ? Math.min(100, Math.round(rows.length * MIN / Math.max(MIN, to - from) * 100)) : null,
    totalMB: total, avgMB: Math.round(sum / rows.length), avgUtilPct: un ? Math.round(util / un) : null, nearlyFullMin: high,
    peak: { mb: peak.p, at: new Date(peak.t).toISOString(), owners: peak.q || peak.o || {} },
    owners: list, heat: heat.map((row) => row.map((c) => (c[1] ? Math.round(c[0] / c[1]) : null))), busiest, series,
  };
}

// Services whose configured peak is well below what the history shows: the
// scheduler plans with that number, so a wrong one means late or no action.
export function peakHints(rows, services) {
  const seen = {};
  for (const r of rows) for (const [id, mb] of Object.entries(r.q || r.o || {})) if (mb > (seen[id]?.mb || 0)) seen[id] = { mb, at: r.t };
  return services.filter((s) => s.gpu && seen[s.id] && seen[s.id].mb > (s.gpu.peakMB || 0) * 1.1 + 200)
    .map((s) => ({ id: s.id, setMB: s.gpu.peakMB || 0, seenMB: seen[s.id].mb, at: new Date(seen[s.id].at).toISOString(), suggestMB: Math.ceil(Math.round(seen[s.id].mb * 1.03) / 100) * 100 }));
}

export function usageCsv(rows) {
  const ids = [...new Set(rows.flatMap((r) => Object.keys(r.o || {})))].sort();
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v ?? '');
  return [['time', 'gpu', 'used_mb', 'peak_mb', 'total_mb', 'util_pct', ...ids].map(q).join(','), ...rows.map((r) => [new Date(r.t).toISOString(), r.i, r.u, r.p, r.n, r.x ?? '', ...ids.map((id) => r.o?.[id] ?? 0)].map(q).join(','))].join('\n') + '\n';
}
