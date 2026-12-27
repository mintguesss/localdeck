// Linux and macOS snapshot with the same shape as the Windows one:
// { ok, at, processes, listen, gpuProcesses, disks, tasks, startup }.
// Every source is a plain command (ps, ss or lsof, df, systemctl, launchctl);
// the parsers are pure so they are tested on any OS.
import fs from 'node:fs';
import { run } from '../util/exec.js';
import { linuxCpuC } from '../computer/vitals.js';

const isMac = process.platform === 'darwin';

// `ps -axo pid=,ppid=,rss=,args=` and `ps -axo pid=,comm=`: rss is KiB. The
// program's own name is asked for separately because it can have spaces in it:
// a full path on macOS ("/Applications/Google Chrome.app/..."), on Linux the
// first 15 characters of what the program calls itself.
const realExe = (pid) => { try { return fs.readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, ''); } catch { return ''; } };
export function parsePs(text, comms = '', exeOf = () => '') {
  const names = new Map(comms.split(/\r?\n/).map((l) => l.match(/^\s*(\d+)\s+(.+?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]])); const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/); if (!m) continue;
    // every program run by a new Node calls itself "MainThread" on Linux
    const first = m[4].split(/\s+/)[0]; if (names.get(m[1]) === 'MainThread') names.set(m[1], exeOf(m[1]) || first); const comm = names.get(m[1]) || first; const exe = comm.startsWith('/') ? comm : first;
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), name: comm.startsWith('/') ? comm.split('/').pop() : comm, exe: exe.startsWith('/') ? exe : null, cmd: m[4].slice(0, 600), wsMB: Math.round(Number(m[3]) / 1024) });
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

// Connections from one program here to a port here: { pid, port }.
// `ss -tnpH state established`: 0 0 127.0.0.1:50000 127.0.0.1:8000 users:(("node",pid=1,fd=2))
export function parseSsTalks(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const c = line.trim().split(/\s+/); const ends = c.filter((x) => /:\d+$/.test(x)).slice(0, 2); const pid = Number((line.match(/pid=(\d+)/) || [])[1]); if (ends.length < 2 || !pid) continue;
    const [a, b] = ends.map((x) => [x.slice(0, x.lastIndexOf(':')).replace(/^\[(::ffff:)?|\]$/g, ''), Number(x.slice(x.lastIndexOf(':') + 1))]); if (a[0] === b[0]) out.push({ pid, port: b[1] });
  }
  return out;
}
// `lsof -nP -iTCP -sTCP:ESTABLISHED -F pn`: p<pid> then n<addr>:<port>-><addr>:<port>
export function parseLsofTalks(text) {
  const out = []; let pid = null;
  for (const line of text.split(/\r?\n/)) {
    if (line[0] === 'p') pid = Number(line.slice(1)); const m = line.match(/^n(.+):\d+->(.+):(\d+)$/); if (m && m[1] === m[2]) out.push({ pid, port: Number(m[3]) });
  }
  return out;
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
    out.push({ name: m[5], usedGB: Math.round(Number(m[3]) / 1048576 * 10) / 10, freeGB: Math.round(Number(m[4]) / 1048576 * 10) / 10, all: Number(m[2]), left: Number(m[4]) });
  }
  // A Mac shows its one disk as "/" (the system alone) and ".../Data" (everything
  // else). Both share the space, so what is not free is what is used.
  const root = out.find((d) => d.name === '/'); if (root && out.some((d) => d.name === '/System/Volumes/Data')) { out.splice(0, out.length, ...out.filter((d) => !d.name.startsWith('/System/Volumes/'))); root.usedGB = Math.round((root.all - root.left) / 1048576 * 10) / 10; }
  for (const d of out) { delete d.all; delete d.left; }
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
  return (r.ok || r.stdout) && !r.killed ? parseLsof(r.stdout) : []; // half an answer is none
}
async function talking() {
  if (!isMac) { const r = await run('ss', ['-tnpH', 'state', 'established'], { timeout: 8000 }); if (r.ok) return parseSsTalks(r.stdout); }
  const r = await run('lsof', ['-nP', '-iTCP', '-sTCP:ESTABLISHED', '-F', 'pn'], { timeout: 10000 }); return r.stdout ? parseLsofTalks(r.stdout) : [];
}

// Bytes through the cards that lead out: [{ id, rx, tx }].
// /proc/net/route has one line per route, the way out goes to 00000000.
export function parseProcNet(route, dev) {
  const out = new Set(route.split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c[1] === '00000000' && c[7] === '00000000').map((c) => c[0]));
  return dev.split(/\r?\n/).map((l) => l.match(/^\s*([^:\s]+):\s*(.+)$/)).filter((m) => m && out.has(m[1])).map((m) => { const n = m[2].trim().split(/\s+/).map(Number); return { id: m[1], rx: n[0], tx: n[8] }; });
}
// `netstat -ibn -I en0`: the line of the card itself (its network is <Link#n>)
export function parseNetstatIb(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/)); const r = rows.find((c) => /^<Link#/.test(c[2])); if (!r || !head) return [];
  // a card without an address has one column less
  const from = r.length - head.length; const at = (k) => Number(r[head.indexOf(k) + from]); const v = { id: r[0], rx: at('Ibytes'), tx: at('Obytes') }; return Number.isFinite(v.rx) && Number.isFinite(v.tx) ? [v] : [];
}
async function netBytes() {
  if (!isMac) return parseProcNet(fs.readFileSync('/proc/net/route', 'utf8'), fs.readFileSync('/proc/net/dev', 'utf8'));
  const way = (await run('route', ['-n', 'get', 'default'], { timeout: 4000 })).stdout.match(/interface:\s*(\w+)/)?.[1]; return way ? parseNetstatIb((await run('netstat', ['-ibn', '-I', way], { timeout: 4000 })).stdout) : [];
}

export async function snapshot({ units = [], labels = [] } = {}) {
  const [ps, names, listen, df, net] = await Promise.all([
    run('ps', ['-axo', 'pid=,ppid=,rss=,args='], { timeout: 10000 }), run('ps', ['-axo', 'pid=,comm='], { timeout: 10000 }),
    listening(),
    run('df', ['-kP'], { timeout: 8000 }),
    netBytes().catch(() => []),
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
  return { ok: true, at: new Date().toISOString(), processes: parsePs(ps.stdout, names.stdout, isMac ? undefined : realExe), listen, net, ...(isMac ? {} : { cpuC: linuxCpuC() }), gpuProcesses: [], disks: parseDf(df.stdout || ''), tasks, startup: [] };
}

export class PosixSnapshot {
  constructor() { this.n = 0; }
  // who talks to whom is for the suggestions only: every eighth time will do
  async snapshot(opts) { const [s, talks] = await Promise.all([snapshot(opts), this.n++ % 8 === 1 ? talking().catch(() => []) : []]); return s.ok ? { ...s, talks } : s; }
  stop() {}
}
