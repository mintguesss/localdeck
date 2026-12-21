// Linux and macOS snapshot with the same shape as the Windows one:
// { ok, at, processes, listen, gpuProcesses, disks, tasks, startup }.
// Every source is a plain command (ps, ss or lsof, df, systemctl, launchctl);
// the parsers are pure so they are tested on any OS.
import { run } from '../util/exec.js';

const isMac = process.platform === 'darwin';

// `ps -axo pid=,ppid=,rss=,comm=,args=`: rss is KiB. comm may be a full path on macOS.
export function parsePs(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/);
    if (!m) continue;
    const comm = m[4]; const args = m[5] || comm;
    const exe = args.split(/\s+/)[0];
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), name: comm.split('/').pop(), exe: exe.startsWith('/') ? exe : null, cmd: args.slice(0, 600), wsMB: Math.round(Number(m[3]) / 1024) });
  }
  return out;
}

// `ss -ltnpH`: LISTEN 0 511 127.0.0.1:8800 0.0.0.0:* users:(("node",pid=1234,fd=21))
export function parseSs(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const c = line.trim().split(/\s+/);
    if (c.length < 4) continue;
    const local = c[3]; const idx = local.lastIndexOf(':'); if (idx < 0) continue;
    const port = Number(local.slice(idx + 1)); if (!Number.isFinite(port)) continue;
    const pid = Number((line.match(/pid=(\d+)/) || [])[1]) || null;
    out.push({ addr: local.slice(0, idx).replace(/^\[|\]$/g, '').replace(/%.*$/, ''), port, pid });
  }
  return dedupe(out);
}

// `lsof -nP -iTCP -sTCP:LISTEN -F pn`: p<pid> then n<addr>:<port> lines.
export function parseLsof(text) {
  const out = []; let pid = null;
  for (const line of text.split(/\r?\n/)) {
    if (line[0] === 'p') pid = Number(line.slice(1));
    else if (line[0] === 'n') {
      const v = line.slice(1); const idx = v.lastIndexOf(':');
      const port = Number(v.slice(idx + 1));
      if (Number.isFinite(port)) out.push({ addr: v.slice(0, idx).replace(/^\[|\]$/g, '').replace(/^\*$/, '0.0.0.0'), port, pid });
    }
  }
  return dedupe(out);
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((l) => { const k = `${l.addr}|${l.port}|${l.pid}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// `df -kP`: Filesystem 1024-blocks Used Available Capacity Mounted-on
const SKIP_FS = /^(tmpfs|devtmpfs|overlay|squashfs|udev|none|map |devfs|efivarfs)/;
const SKIP_MOUNT = /^\/(proc|sys|dev|run|snap|boot\/efi|System\/Volumes\/(VM|Preboot|Update|xarts|iSCPreboot|Hardware))(\/|$)/;
export function parseDf(text) {
  const out = [];
  for (const line of text.split(/\r?\n/).slice(1)) {
    const m = line.match(/^(.+?)\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+(.+)$/);
    if (!m || SKIP_FS.test(m[1]) || SKIP_MOUNT.test(m[5])) continue;
    if (Number(m[2]) < 1048576) continue; // under 1 GB: not a real disk
    out.push({ name: m[5], usedGB: Math.round(Number(m[3]) / 1048576 * 10) / 10, freeGB: Math.round(Number(m[4]) / 1048576 * 10) / 10 });
  }
  const seen = new Set();
  return out.filter((d) => { const k = `${d.usedGB}|${d.freeGB}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// `systemctl --user show -p Id,ActiveState,UnitFileState unit...` prints blank-line separated blocks.
export function parseSystemctlShow(text) {
  return text.split(/\r?\n\r?\n/).map((block) => {
    const kv = Object.fromEntries(block.split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    if (!kv.Id) return null;
    return { name: kv.Id, exists: kv.LoadState !== 'not-found', state: kv.ActiveState === 'active' ? 'Running' : kv.ActiveState, enabled: kv.UnitFileState === 'enabled' };
  }).filter(Boolean);
}

// `launchctl list`: PID Status Label
export function parseLaunchctlList(text) {
  const out = new Map();
  for (const line of text.split(/\r?\n/).slice(1)) {
    const c = line.trim().split(/\t|\s+/); if (c.length < 3) continue;
    out.set(c[2], { name: c[2], exists: true, state: c[0] !== '-' ? 'Running' : 'Stopped', lastResult: Number(c[1]) || 0, enabled: true });
  }
  return out;
}

async function listening() {
  if (!isMac) {
    const r = await run('ss', ['-ltnpH'], { timeout: 8000 });
    if (r.ok) return parseSs(r.stdout);
  }
  const r = await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn'], { timeout: 10000 });
  return r.ok || r.stdout ? parseLsof(r.stdout) : [];
}

export async function listeningPorts() { return listening(); }

export async function snapshot({ units = [], labels = [] } = {}) {
  const [ps, listen, df] = await Promise.all([
    run('ps', ['-axo', 'pid=,ppid=,rss=,comm=,args='], { timeout: 10000 }),
    listening(),
    run('df', ['-kP'], { timeout: 8000 }),
  ]);
  if (!ps.ok) return { ok: false, error: ps.error || 'ps failed' };
  let tasks = [];
  if (units.length && !isMac) {
    const r = await run('systemctl', ['--user', 'show', '-p', 'Id,LoadState,ActiveState,UnitFileState', ...units], { timeout: 8000 });
    if (r.ok) tasks = parseSystemctlShow(r.stdout);
  }
  if (labels.length && isMac) {
    const r = await run('launchctl', ['list'], { timeout: 8000 });
    const all = r.ok ? parseLaunchctlList(r.stdout) : new Map();
    tasks = labels.map((l) => all.get(l) || { name: l, exists: false });
  }
  return { ok: true, at: new Date().toISOString(), processes: parsePs(ps.stdout), listen, gpuProcesses: [], disks: parseDf(df.stdout || ''), tasks, startup: [] };
}

export class PosixSnapshot {
  snapshot(opts) { return snapshot(opts); }
  stop() {}
}
