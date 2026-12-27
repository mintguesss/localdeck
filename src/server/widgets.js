// Read-only views of the state for other tools: a flat JSON for dashboard
// widgets (Homepage customapi, Homarr, Uptime Kuma JSON query, the Windows
// tray, phone widgets) and Prometheus text for /metrics. Both are open to the
// read-only token, so neither carries paths, commands, keys or logs.

const gbText = (mb) => (mb == null ? '–' : `${(mb / 1024).toFixed(1)} GB`);

export function widgetData(hub) {
  const st = hub.state || {}; const g = st.gpu;
  const svcs = hub.services.filter((s) => !s.optional);
  const up = svcs.filter((s) => st.statuses?.[s.id]?.up);
  const down = svcs.filter((s) => !st.statuses?.[s.id]?.up).map((s) => s.name || s.id);
  const holders = hub.services.map((s) => ({ name: s.name || s.id, mb: st.statuses?.[s.id]?.vramMB || 0 })).filter((x) => x.mb > 0).sort((a, b) => b.mb - a.mb);
  const alerts = st.alerts || [];
  const sc = st.scheduler;
  return {
    host: hub.config?.ui?.name || st.host || '', platform: st.platform || '', battery: hub.battery ?? null, at: st.at || null,
    gpu: g?.name || null,
    vramUsedMB: g?.usedMB ?? null, vramTotalMB: g?.totalMB ?? null,
    vramPct: g ? Math.round(g.usedMB / g.totalMB * 100) : null,
    vram: g ? `${(g.usedMB / 1024).toFixed(1)} / ${(g.totalMB / 1024).toFixed(1)} GB` : '–',
    ...(st.gpus?.length > 1 ? { gpus: st.gpus.map((x) => ({ index: x.index, name: x.name, usedMB: x.usedMB, totalMB: x.totalMB, utilPct: x.utilPct ?? null })) } : {}),
    oom24h: st.oom24h ?? 0, mode: st.mode?.name || null,
    gpuUtilPct: g?.utilPct ?? null, tempC: g?.tempC ?? null,
    servicesUp: up.length, servicesTotal: svcs.length, services: `${up.length}/${svcs.length}`, down,
    alerts: alerts.length, alertTitles: alerts.slice(0, 5).map((a) => a.title),
    topHolder: holders[0] ? `${holders[0].name} ${gbText(holders[0].mb)}` : '–',
    holders: holders.slice(0, 6),
    scheduler: !sc?.ok ? 'no-data' : (sc.devices || [sc]).some((d) => d.deficit > 0) ? 'short' : 'ok',
    deficitMB: sc?.ok ? Math.max(0, sc.deficit) : null,
    status: down.length || alerts.some((a) => a.level === 'error') ? 'bad' : alerts.length ? 'warn' : 'ok',
    cpuPct: st.cpuPct ?? null, cpuC: st.cpuC ?? null,
    memPct: st.mem ? Math.round((1 - st.mem.freeMB / st.mem.totalMB) * 100) : null,
  };
}

const esc = (v) => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
const labels = (o) => { const e = Object.entries(o); return e.length ? `{${e.map(([k, v]) => `${k}="${esc(v)}"`).join(',')}}` : ''; };

export function metricsText(hub, { now = Date.now() } = {}) {
  const st = hub.state || {};
  const out = [];
  const fam = (name, help, type, rows) => {
    const r = rows.filter((x) => x && Number.isFinite(x[1]));
    if (!r.length) return;
    out.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    for (const [l, v] of r) out.push(`${name}${labels(l)} ${v}`);
  };
  const MB = 1048576;
  const gpus = st.gpus?.length ? st.gpus : st.gpu ? [st.gpu] : [];
  const gl = (g, i) => ({ gpu: String(g.index ?? i), name: g.name || '' });
  fam('localdeck_gpu_memory_used_bytes', 'GPU memory in use.', 'gauge', gpus.map((g, i) => [gl(g, i), g.usedMB * MB]));
  fam('localdeck_gpu_memory_total_bytes', 'GPU memory size.', 'gauge', gpus.map((g, i) => [gl(g, i), g.totalMB * MB]));
  fam('localdeck_gpu_utilization_ratio', 'GPU utilization, 0 to 1.', 'gauge', gpus.map((g, i) => [gl(g, i), g.utilPct == null ? NaN : g.utilPct / 100]));
  fam('localdeck_gpu_temperature_celsius', 'GPU temperature.', 'gauge', gpus.map((g, i) => [gl(g, i), g.tempC ?? NaN]));
  fam('localdeck_gpu_power_watts', 'GPU power draw.', 'gauge', gpus.map((g, i) => [gl(g, i), g.powerW ?? NaN]));
  const sl = (s) => ({ service: s.id, name: s.name || s.id });
  fam('localdeck_service_up', '1 when the service is running.', 'gauge', hub.services.map((s) => [sl(s), st.statuses?.[s.id]?.up ? 1 : 0]));
  fam('localdeck_service_vram_bytes', 'GPU memory held by the service.', 'gauge', hub.services.filter((s) => st.statuses?.[s.id]).map((s) => [sl(s), (st.statuses[s.id].vramMB || 0) * MB]));
  fam('localdeck_service_memory_bytes', 'RAM held by the service.', 'gauge', hub.services.filter((s) => st.statuses?.[s.id]?.memMB != null).map((s) => [sl(s), st.statuses[s.id].memMB * MB]));
  fam('localdeck_service_uptime_ratio', 'Share of checks the service was up.', 'gauge', hub.services.flatMap((s) => {
    const u = st.uptime?.[s.id]; if (!u) return [];
    return [[{ ...sl(s), window: '24h' }, u.h24 == null ? NaN : u.h24 / 100], [{ ...sl(s), window: '7d' }, u.d7 == null ? NaN : u.d7 / 100]];
  }));
  fam('localdeck_service_crashes_24h', 'Unexpected stops in the last 24 hours.', 'gauge', hub.services.map((s) => [sl(s), st.uptime?.[s.id]?.crashes24h ?? NaN]));
  fam('localdeck_service_vram_priority', 'Scheduler priority of GPU services.', 'gauge', hub.services.filter((s) => s.gpu).map((s) => [sl(s), s.gpu.priority ?? 0]));
  const lv = { info: 0, warn: 0, error: 0 }; for (const a of st.alerts || []) lv[a.level] = (lv[a.level] || 0) + 1;
  fam('localdeck_alerts', 'Open alerts by level.', 'gauge', Object.entries(lv).map(([level, n]) => [{ level }, n]));
  const sc = st.scheduler;
  if (sc?.ok) {
    fam('localdeck_scheduler_deficit_bytes', 'GPU memory the scheduler still needs to free.', 'gauge', [[{}, Math.max(0, sc.deficit) * MB]]);
    fam('localdeck_scheduler_demands', 'Workloads that need GPU memory right now.', 'gauge', [[{}, (sc.demands || []).length]]);
  }
  fam('localdeck_oom_24h', 'Out-of-memory errors seen in the last 24 hours.', 'gauge', [[{}, st.oom24h ?? NaN]]);
  fam('localdeck_gpu_leases', 'Granted VRAM leases.', 'gauge', [[{}, hub.scheduler?.leases?.size ?? 0]]);
  fam('localdeck_cpu_utilization_ratio', 'CPU utilization, 0 to 1.', 'gauge', [[{}, st.cpuPct == null ? NaN : st.cpuPct / 100]]);
  if (st.cpuC != null) fam('localdeck_cpu_temperature_celsius', 'CPU temperature, where the system or LibreHardwareMonitor tells it.', 'gauge', [[{}, st.cpuC]]);
  if (st.mem) {
    fam('localdeck_memory_used_bytes', 'RAM in use.', 'gauge', [[{}, (st.mem.totalMB - st.mem.freeMB) * MB]]);
    fam('localdeck_memory_total_bytes', 'RAM size.', 'gauge', [[{}, st.mem.totalMB * MB]]);
  }
  fam('localdeck_disk_free_bytes', 'Free disk space.', 'gauge', (st.disks || []).map((d) => [{ disk: d.name }, Math.round(d.freeGB * 1e9)]));
  const day = (hub.calls?.calls || []).filter((c) => now - Date.parse(c.at) < 86400000);
  const byKey = new Map();
  for (const c of day) { const k = `${c.provider}\u0000${c.model}\u0000${c.ok}`; byKey.set(k, (byKey.get(k) || 0) + 1); }
  fam('localdeck_ai_calls_24h', 'AI calls through LocalDeck in the last 24 hours (count only).', 'gauge', [...byKey].map(([k, n]) => { const [provider, model, ok] = k.split('\u0000'); return [{ provider, model, ok }, n]; }));
  fam('localdeck_up', 'LocalDeck is running.', 'gauge', [[{}, 1]]);
  return out.join('\n') + '\n';
}
