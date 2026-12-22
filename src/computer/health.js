// Turns raw facts about the machine into findings a person can act on. Each one
// is { code, level, ...values }; the page has the sentences. Pure functions.

// level: error (act now) | warn (look at it) | info (good to know)
export function assess(raw, { disks = [], startupCount = null } = {}) {
  const out = []; const add = (code, level, x = {}) => out.push({ code, level, ...x });
  if (!raw) return out;
  for (const d of raw.disks || []) {
    if (d.health && !/^healthy$/i.test(d.health)) add('disk-unhealthy', 'error', { x: d.name, v: d.health });
    if (d.wear != null && d.wear >= 80) add('disk-worn', d.wear >= 95 ? 'error' : 'warn', { x: d.name, n: d.wear });
    if (d.temp != null && d.temp >= 70) add('disk-hot', 'warn', { x: d.name, n: d.temp });
  }
  for (const d of disks) {
    const total = d.usedGB + d.freeGB; if (!total) continue; const pct = d.freeGB / total * 100;
    if ((pct < 5 && d.freeGB < 40) || d.freeGB < 10) add('space-critical', 'error', { x: d.name, n: Math.round(d.freeGB) });
    else if ((pct < 15 && d.freeGB < 80) || d.freeGB < 25) add('space-low', 'warn', { x: d.name, n: Math.round(d.freeGB) });
  }
  const e = raw.events || {};
  if (e.diskErrors) add('disk-errors', 'error', { n: e.diskErrors });
  if (e.bugchecks) add('blue-screens', 'error', { n: e.bugchecks });
  if (e.hardware) add('hardware-errors', 'warn', { n: e.hardware });
  if (e.badShutdowns) add('bad-shutdowns', 'warn', { n: e.badShutdowns });
  if (e.updateFailures) add('update-failures', 'warn', { n: e.updateFailures, list: (e.updateNames || []).slice(0, 4) });
  const crashes = (raw.crashes || []).filter((c) => c.count > 0);
  if (crashes.length) add('app-crashes', crashes.some((c) => c.count >= 5) ? 'warn' : 'info', { n: crashes.reduce((a, c) => a + c.count, 0), list: crashes.slice(0, 5).map((c) => `${c.name} ×${c.count}`) });
  if (raw.failedTasks?.length) add('failed-tasks', 'info', { n: raw.failedTasks.length, list: raw.failedTasks.slice(0, 6).map((t) => t.name) });
  if (raw.pendingReboot) add('pending-reboot', 'warn');
  if (raw.uptimeDays >= 14) add('long-uptime', 'info', { n: Math.floor(raw.uptimeDays) });
  if (raw.antivirus) {
    if (raw.antivirus.realtime === false) add('antivirus-off', 'error');
    else if (raw.antivirus.signatureAgeDays >= 7) add('antivirus-old', 'warn', { n: raw.antivirus.signatureAgeDays });
  }
  if (raw.firewallOff?.length) add('firewall-off', 'error', { list: raw.firewallOff });
  if (startupCount != null && startupCount >= 15) add('many-startup', 'info', { n: startupCount });
  const rank = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

// "Why is it slow right now?" s is one short measurement:
// { cpuPct, cpuTop: [{ name, pct }], memFreeMB, memTotalMB, commitPct, pagesPerSec,
//   diskBusyPct, cpuSpeedPct, freeC: {freeGB,totalGB,name}, gpuUtil, vramPct, memTop, uptimeDays, startupCount, powerSaver }
export function diagnose(s) {
  const out = []; const add = (code, weight, x = {}) => out.push({ code, weight, ...x });
  const freePct = s.memTotalMB ? s.memFreeMB / s.memTotalMB * 100 : 100;
  if (freePct < 8 || s.commitPct >= 92) add('memory-full', 100, { n: Math.max(0, Math.round(freePct)), list: names(s.memTop, (m) => gb(m.mb)), go: 'apps' });
  else if (freePct < 18 && !(s.pagesPerSec > 1000)) add('memory-tight', 55, { n: Math.round(freePct), list: names(s.memTop, (m) => gb(m.mb)), go: 'apps' });
  if (s.pagesPerSec > 1000 && freePct < 25) add('swapping', 80, { n: Math.round(s.pagesPerSec), list: names(s.memTop, (m) => gb(m.mb)), go: 'apps' });
  if (s.cpuPct >= 85) add('cpu-full', 90, { n: s.cpuPct, list: names(s.cpuTop, (c) => `${c.pct}%`), go: 'apps' });
  else if (s.cpuTop?.[0]?.pct >= 40) add('cpu-one', 45, { x: s.cpuTop[0].name, n: s.cpuTop[0].pct, go: 'apps' });
  if (s.diskBusyPct >= 85) add('disk-busy', 85, { n: s.diskBusyPct });
  if (s.freeC && (s.freeC.freeGB < 15 || s.freeC.freeGB / s.freeC.totalGB < 0.07)) add('system-disk-full', 75, { x: s.freeC.name, n: Math.round(s.freeC.freeGB), go: 'disk' });
  if (s.cpuSpeedPct != null && s.cpuSpeedPct < 60 && s.cpuPct >= 40) add('cpu-throttled', 70, { n: s.cpuSpeedPct });
  if (s.powerSaver) add('power-saver', 50);
  if (s.vramPct >= 95) add('vram-full', 60, { n: s.vramPct, go: 'gpu' });
  else if (s.gpuUtil >= 95) add('gpu-busy', 35, { n: s.gpuUtil, go: 'gpu' });
  if (s.uptimeDays >= 14) add('restart-due', 25, { n: Math.floor(s.uptimeDays) });
  if (s.startupCount >= 15) add('many-startup', 20, { n: s.startupCount, go: 'startup' });
  return out.sort((a, b) => b.weight - a.weight);
}
const gb = (mb) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);
const names = (l, f) => (l || []).slice(0, 4).map((x) => `${x.name} ${f(x)}`);
