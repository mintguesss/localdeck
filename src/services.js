// Services: who is running, who owns which process (and its VRAM), and how to
// start, stop and autostart each one. Status resolution is a pure function so
// it can be tested without a machine.
import path from 'node:path';
import { run, isWindows, spawnDetached } from './util/exec.js';

export function buildTree(processes) {
  const byPid = new Map(); const children = new Map();
  for (const p of processes) { byPid.set(p.pid, p); if (!children.has(p.ppid)) children.set(p.ppid, []); children.get(p.ppid).push(p.pid); }
  return { byPid, children };
}

export function descendants(tree, pid, limit = 200) {
  const out = []; const stack = [pid]; const seen = new Set();
  while (stack.length && out.length < limit) {
    const cur = stack.pop(); if (seen.has(cur)) continue; seen.add(cur); out.push(cur);
    for (const c of tree.children.get(cur) || []) stack.push(c);
  }
  return out;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\//g, '\\');

// Attribute every process to at most one service: port owners and their
// children first, then the longest matching path/command fragment.
export function attribute(services, snap) {
  const tree = buildTree(snap.processes || []);
  const owner = new Map();
  const roots = [];
  for (const s of services) {
    for (const port of s.ports || []) {
      for (const l of (snap.listen || []).filter((x) => x.port === port)) {
        const p = tree.byPid.get(l.pid);
        if (!p || /^tailscaled/i.test(p.name || '')) continue;
        if (!owner.has(l.pid)) { owner.set(l.pid, s.id); roots.push([l.pid, s.id]); }
      }
    }
  }
  // children of a port owner belong to it, unless they own a port themselves
  for (const [pid, id] of roots) for (const d of descendants(tree, pid)) if (!owner.has(d)) owner.set(d, id);
  const matchers = [];
  for (const s of services) for (const m of s.match || []) matchers.push({ id: s.id, m: norm(m) });
  matchers.sort((a, b) => b.m.length - a.m.length);
  for (const p of snap.processes || []) {
    if (owner.has(p.pid)) continue;
    const text = norm(`${p.exe || ''} ${p.cmd || ''}`);
    const hit = matchers.find((x) => text.includes(x.m));
    if (hit) for (const d of descendants(tree, p.pid)) if (!owner.has(d)) owner.set(d, hit.id);
  }
  return { owner, tree };
}

const addByGpu = (acc, by) => { if (!by) return acc; const out = acc || {}; for (const [i, mb] of Object.entries(by)) out[i] = (out[i] || 0) + mb; return out; };

// What the rest uses cannot be more than the card's real use minus what the
// services hold, whatever Windows reports. The desktop (dwm.exe) gives way
// first, since its number is the one that runs away; then all in proportion.
function trim(others, get, put, room) {
  let over = others.reduce((a, p) => a + get(p), 0) - room; if (!(over > 0)) return;
  for (const p of others) if (/^dwm(\.exe)?$/i.test(p.name)) { const cut = Math.min(over, get(p)); put(p, get(p) - cut); over -= cut; }
  const sum = others.reduce((a, p) => a + get(p), 0); if (over > 0 && sum) for (const p of others) put(p, Math.round(get(p) * room / sum));
}

export function resolveStatus(services, snap, probes = {}, cards = []) {
  const { owner, tree } = attribute(services, snap);
  const gpuByPid = new Map((snap.gpuProcesses || []).map((g) => [g.pid, g]));
  const result = {};
  for (const s of services) {
    const ports = (s.ports || []).map((port) => {
      const l = (snap.listen || []).find((x) => x.port === port && !/^tailscaled/i.test(tree.byPid.get(x.pid)?.name || ''));
      return { port, up: Boolean(l), pid: l?.pid ?? null, addr: l?.addr ?? null };
    });
    const pids = [...owner.entries()].filter(([, id]) => id === s.id).map(([pid]) => pid);
    let vramMB = 0; let sharedMB = 0; let memMB = 0; let vramByGpu = null;
    for (const pid of pids) { const g = gpuByPid.get(pid); if (g) { vramMB += g.dedicatedMB || 0; sharedMB += g.sharedMB || 0; vramByGpu = addByGpu(vramByGpu, g.byGpu); } memMB += tree.byPid.get(pid)?.wsMB || 0; }
    const probe = probes[s.id] || null;
    // A port-less service run by a scheduled task counts as up while the task
    // runs (its process may belong to SYSTEM, whose command line we can't read).
    const taskRunning = s.startup?.type === 'scheduled-task' && (snap.tasks || []).some((t) => t.name === s.startup.task && t.state === 'Running');
    const up = ports.length ? ports.every((p) => p.up) : (pids.length > 0 || taskRunning);
    const partial = ports.length > 1 && ports.some((p) => p.up) && !up;
    result[s.id] = { id: s.id, up, partial, ports, pids, vramMB, ...(vramByGpu ? { vramByGpu } : {}), sharedMB, memMB, health: probe, autostart: autostartState(s, snap) };
  }
  // GPU memory nobody claimed (desktop, browsers, games...)
  let unclaimed = 0; let unclaimedByGpu = null; let others = [];
  for (const g of snap.gpuProcesses || []) {
    if (owner.has(g.pid) || !g.dedicatedMB) continue;
    others.push({ pid: g.pid, name: tree.byPid.get(g.pid)?.name || `pid ${g.pid}`, dedicatedMB: g.dedicatedMB, sharedMB: g.sharedMB, ...(g.byGpu ? { byGpu: { ...g.byGpu } } : {}) });
  }
  const held = Object.values(result); const many = others.some((p) => p.byGpu);
  for (const c of cards || []) {
    if (c.usedMB == null) continue;
    if (many) trim(others, (p) => p.byGpu?.[c.index] || 0, (p, mb) => { p.dedicatedMB += mb - p.byGpu[c.index]; p.byGpu[c.index] = mb; }, Math.max(0, c.usedMB - held.reduce((a, s) => a + (s.vramByGpu?.[c.index] || 0), 0)));
    else if (cards.length === 1) trim(others, (p) => p.dedicatedMB, (p, mb) => { p.dedicatedMB = mb; }, Math.max(0, c.usedMB - held.reduce((a, s) => a + s.vramMB, 0)));
  }
  others = others.filter((p) => p.dedicatedMB > 0); for (const p of others) { unclaimed += p.dedicatedMB; unclaimedByGpu = addByGpu(unclaimedByGpu, p.byGpu); }
  others.sort((a, b) => b.dedicatedMB - a.dedicatedMB);
  return { services: result, unclaimedVramMB: unclaimed, ...(unclaimedByGpu ? { unclaimedByGpu } : {}), otherGpuProcesses: others.slice(0, 12) };
}

export function autostartState(s, snap) {
  const st = s.startup || { type: 'none' };
  switch (st.type) {
    case 'scheduled-task': {
      const t = (snap.tasks || []).find((x) => x.name === st.task);
      if (!t || !t.exists) return { type: st.type, enabled: false, exists: false, toggle: false, detail: `task ${st.task} not found` };
      return { type: st.type, enabled: t.enabled, exists: true, toggle: true, state: t.state, lastResult: t.lastResult, lastRun: t.lastRun };
    }
    case 'startup-folder': {
      const l = (snap.startup || []).find((x) => x.file.toLowerCase() === String(st.file).toLowerCase());
      return { type: st.type, enabled: Boolean(l?.enabled), exists: Boolean(l), toggle: Boolean(l), target: l?.target };
    }
    case 'pm2': return { type: st.type, enabled: true, exists: true, toggle: false, detail: 'pm2 resurrect' };
    case 'docker': return { type: st.type, enabled: null, exists: true, toggle: true, detail: `container ${st.container}` };
    case 'command': return { type: st.type, enabled: false, exists: true, toggle: false, detail: 'started from LocalDeck' };
    case 'systemd-user': case 'launchd': {
      const t = (snap.tasks || []).find((x) => x.name === (st.unit || st.label) || x.name === `${st.unit}.service`);
      if (!t) return { type: st.type, enabled: null, exists: true, toggle: true };
      return { type: st.type, enabled: st.type === 'launchd' ? t.exists : t.enabled, exists: t.exists, toggle: t.exists, state: t.state, lastResult: t.lastResult };
    }
    case 'on-demand': return { type: st.type, enabled: null, exists: true, toggle: false, detail: st.by ? `started by ${st.by}` : 'started on demand' };
    default: return { type: st.type || 'none', enabled: false, exists: false, toggle: false };
  }
}

// ---------- control ----------
function pm2(args) {
  return isWindows ? run('cmd.exe', ['/d', '/c', 'pm2', ...args], { timeout: 30000 }) : run('pm2', args, { timeout: 30000 });
}

// Asked to end, a program may take a moment; until then it still holds its port.
async function gone(pid, ms = 10000) { for (const end = Date.now() + ms; Date.now() < end;) { try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') return true; } await new Promise((r) => setTimeout(r, 100)); } return false; }

export async function stopService(s, snap, { selfPid = process.pid } = {}) {
  const st = s.startup || {};
  const steps = [];
  const win = isWindows ? await import('./platform/windows.js') : null;
  if (st.type === 'scheduled-task' && win) steps.push(['stop task', await win.scheduledTask.stop(st.task)]);
  if (st.type === 'pm2') { steps.push(['pm2 stop', await pm2(['stop', st.name])]); return summarize(steps); }
  if (st.type === 'docker') { steps.push(['docker stop', await run('docker', ['stop', st.container], { timeout: 60000 })]); return summarize(steps); }
  if (st.type === 'systemd-user') { steps.push(['systemctl stop', await run('systemctl', ['--user', 'stop', st.unit])]); return summarize(steps); }
  if (st.type === 'launchd') { steps.push(['launchctl stop', await run('launchctl', ['stop', st.label])]); return summarize(steps); }
  // Kill whatever still owns the service's ports, with its children.
  const { owner } = attribute([s], snap);
  const roots = new Set();
  for (const port of s.ports || []) for (const l of (snap.listen || []).filter((x) => x.port === port)) roots.add(l.pid);
  for (const name of s.stopAlso || []) for (const p of snap.processes || []) if ((p.name || '').toLowerCase() === name.toLowerCase()) roots.add(p.pid);
  for (const pid of roots) {
    if (!pid || pid === selfPid || pid === 4 || !owner.has(pid) && !(s.stopAlso || []).length) continue;
    if (win) steps.push([`kill ${pid}`, await win.killTree(pid)]);
    else { const r = await run('kill', ['-TERM', String(pid)]); if (r.ok) await gone(pid); steps.push([`kill ${pid}`, r]); }
  }
  return summarize(steps);
}

// env: extra variables for a program LocalDeck starts itself (picking its GPU).
export async function startService(s, { env } = {}) {
  const st = s.startup || {};
  const win = isWindows ? await import('./platform/windows.js') : null;
  switch (st.type) {
    case 'scheduled-task': return summarize([['start task', await win.scheduledTask.start(st.task)]]);
    case 'startup-folder': return summarize([['run shortcut', await win.startupFolder.run(st.file)]]);
    case 'pm2': return summarize([['pm2 start', await pm2(['start', st.name])]]);
    case 'docker': return summarize([['docker start', await run('docker', ['start', st.container], { timeout: 60000 })]]);
    case 'systemd-user': return summarize([['systemctl start', await run('systemctl', ['--user', 'start', st.unit])]]);
    case 'launchd': return summarize([['launchctl start', await run('launchctl', ['start', st.label])]]);
    case 'command': {
      const [file, ...args] = st.argv || [];
      if (!file) return { ok: false, message: 'startup.argv is empty' };
      const pid = spawnDetached(file, args, { cwd: st.cwd || s.cwd, env });
      return { ok: true, message: `started pid ${pid}` };
    }
    default: return { ok: false, message: `no way to start a "${st.type || 'none'}" service` };
  }
}

export async function setAutostart(s, enabled) {
  const st = s.startup || {};
  const win = isWindows ? await import('./platform/windows.js') : null;
  switch (st.type) {
    case 'scheduled-task': return summarize([[enabled ? 'enable task' : 'disable task', await (enabled ? win.scheduledTask.enable(st.task) : win.scheduledTask.disable(st.task))]]);
    case 'startup-folder': return summarize([[enabled ? 'move shortcut back' : 'move shortcut aside', await win.startupFolder.setEnabled(st.file, enabled)]]);
    case 'systemd-user': return summarize([[enabled ? 'enable' : 'disable', await run('systemctl', ['--user', enabled ? 'enable' : 'disable', st.unit])]]);
    case 'launchd': return summarize([[enabled ? 'load' : 'unload', await run('launchctl', [enabled ? 'load' : 'unload', '-w', st.plist])]]);
    case 'docker': return summarize([[enabled ? 'restart policy unless-stopped' : 'restart policy no', await run('docker', ['update', '--restart', enabled ? 'unless-stopped' : 'no', st.container])]]);
    default: return { ok: false, message: `autostart for "${st.type || 'none'}" is managed elsewhere` };
  }
}

function summarize(steps) {
  const failed = steps.filter(([, r]) => !r.ok);
  return { ok: failed.length === 0, message: steps.map(([n, r]) => `${n}: ${r.ok ? 'ok' : (r.stderr || r.error || 'failed').trim().split(/\r?\n/)[0]}`).join('; ') || 'nothing to do' };
}

export function serviceCwd(s, projects) {
  if (s.cwd) return s.cwd;
  const p = projects.find((x) => x.id === s.project || path.resolve(x.path) === path.resolve(s.project || '.'));
  return p?.path || null;
}
