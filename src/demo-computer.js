// The Computer page for the demo: a made-up disk, programs and problems. Plans
// and confirmations work like the real ones, but running one changes only this
// pretend machine. Nothing here reads or touches the real computer.
import path from 'node:path';
import { Computer } from './computer/index.js';
import { finish, index, forget } from './computer/disk.js';
import { guard } from './computer/guard.js';

const GB = 1024 ** 3; const MB = 1048576; const H = 'C:\\Users\\demo'; const DAY = 86400000;
const win = path.win32;

function tree(root, total, leaves, files) {
  // leaves: [path, GB, files, days old]; parents are summed up from them
  const now = Date.now(); const nodes = new Map(); const add = (p, b, n, t) => { const x = nodes.get(p) || [p, 0, 0, 0]; x[1] += b; x[2] += n; x[3] = Math.max(x[3], t); nodes.set(p, x); };
  const up = (p, b, n, t) => { for (let d = win.dirname(p); ; d = win.dirname(d)) { add(d, b, n, t); if (d === root) break; } };
  for (const [p, g, n, d] of leaves) { add(p, g * GB, n, now - d * DAY); up(p, g * GB, n, now - d * DAY); }
  const big = files.map(([p, g, d]) => { up(p, g * GB, 1, now - d * DAY); return [p, g * GB, now - d * DAY]; });
  const kinds = { '.mp4': [31 * GB, 160], '.safetensors': [44 * GB, 22], '.gguf': [26 * GB, 5], '.zip': [9 * GB, 40], '.dll': [38 * GB, 42000], '.pak': [71 * GB, 300], '.vhdx': [36 * GB, 1], '.jpg': [12 * GB, 9000], '.pdf': [2 * GB, 900], '.bin2': [38 * GB, 210000] };
  const sum = nodes.get(root)[1]; return finish({ root, total: Math.max(sum, total * GB), files: 612000, dirs: 90000, denied: 214, online: 0, ms: 18000, nodes: [...nodes.values()].map((n) => (n[0] === root ? [root, Math.max(sum, total * GB), 612000, now] : n)), big, kinds });
}
const scanC = () => tree('C:\\', 0, [['C:\\Windows', 31, 210000, 1], ['C:\\Program Files (x86)\\Steam\\steamapps\\common\\Space Truckers', 71, 5200, 3], [`${H}\\AppData\\Local\\pip\\cache`, 11.4, 9000, 20], [`${H}\\AppData\\Local\\npm-cache`, 2.1, 30000, 5], [`${H}\\AppData\\Local\\Temp`, 6.8, 4100, 9], [`${H}\\.ollama\\models`, 52, 30, 4], [`${H}\\AppData\\Local\\Chatty`, 3.4, 800, 0], [`${H}\\Pictures`, 12.2, 9100, 30], [`${H}\\Videos\\Screen recordings`, 24, 150, 12], [`${H}\\Desktop\\course material`, 2.1, 340, 60]], [['C:\\hiberfil.sys', 25.6, 0], ['C:\\pagefile.sys', 9, 0], [`${H}\\AppData\\Local\\Docker\\wsl\\disk\\docker_data.vhdx`, 36, 0], [`${H}\\Downloads\\ubuntu-26.04.iso`, 5.8, 200], [`${H}\\Desktop\\course material.zip`, 1.9, 61], [`${H}\\Videos\\holiday-2024.mp4`, 7.4, 500]]);
const scanD = () => tree('D:\\', 0, [['D:\\projects\\ComfyUI\\models', 31, 24, 12], ['D:\\projects\\ComfyUI\\.venv', 6.1, 41000, 40], ['D:\\projects\\side-webapp\\node_modules', 0.9, 38000, 1], ['D:\\projects\\old-experiment\\.venv', 4.2, 39000, 140], ['D:\\projects\\old-experiment\\data', 2.4, 900, 140], ['D:\\backup\\photos', 210, 52000, 7], ['D:\\Games\\Old Launcher', 48, 7000, 420]], [['D:\\Videos\\raw-footage.mkv', 88, 95], ['D:\\Videos\\copy of raw-footage.mkv', 88, 94]]);

const P = (pid, name, wsMB, cmd = '', exe = null) => ({ pid, ppid: 1, name, wsMB, cmd, exe });
export const demoProcesses = () => [P(4, 'System', 30), P(900, 'svchost.exe', 1500), P(901, 'dwm.exe', 260), P(902, 'explorer.exe', 310), ...Array.from({ length: 24 }, (_, i) => P(2000 + i, 'chrome.exe', 180 + (i * 37) % 160)), P(3001, 'Chatty.exe', 610), P(3002, 'Chatty.exe', 540), P(3100, 'steam.exe', 420), P(3101, 'steamwebhelper.exe', 380), P(3200, 'Code.exe', 1900), P(3300, 'python.exe', 2400, 'python train.py'), P(3400, 'Music.exe', 340), P(3401, 'mesh.exe', 46), P(3402, 'SecurityHealthSystray.exe', 13), P(9000, 'transcriber.exe', 3100), P(9001, 'comfy.exe', 5200), P(9002, 'ollama.exe', 600)];

const TARGETS = [['temp', 5.1, 212, 3], ['pip', 11.4, 9], ['npm', 2.1, 3], ['chrome', 1.3, 900, 0, 'chrome'], ['shaders', 0.8, 60], ['dumps', 0.4, 4]];

export class DemoComputer extends Computer {
  constructor(hub) {
    super(hub, { sys: { home: H, platform: 'win32', env: {}, drives: () => ['C:\\', 'D:\\'], stayAwake: () => () => {}, power: async () => ({ ok: true, message: 'demo' }), wake: async () => ({ ok: true, message: 'demo' }), alive: () => false, end: async () => {}, sleep: async () => {},
      updates: async () => ({ ok: true, canInstall: true, items: this.upd }), setStartup: async (e, on) => { this.items.find((x) => x.name === e.name).enabled = on; return { ok: true, message: 'ok' }; }, startup: async () => this.items,
      sample: async () => ({ cpuPct: 31, procs: [{ pid: 3300, pct: 18.2 }, { pid: 2000, pct: 6.1 }], diskBusyPct: 12, pagesPerSec: 1800, cpuSpeedPct: 118, memFreeMB: 7100, memTotalMB: 65536, commitPct: 84, uptimeDays: 16.2, powerSaver: false }),
      health: async () => this.raw, binInfo: async () => [{ drive: 'C', bytes: 3.2 * GB, items: 41, maxMB: 24000, bypass: false, sizeGB: 1000 }, { drive: 'D', bytes: 0, items: 0, maxMB: 48000, bypass: false, sizeGB: 2000 }] } });
    this.raw = { disks: [{ name: 'Demo NVMe 1TB', health: 'Healthy', wear: 11, temp: 44 }], letters: [{ letter: 'C', disk: '0' }, { letter: 'D', disk: '1' }], events: { updateFailures: 2, updateNames: ['2026-12 Cumulative Update'] }, crashes: [{ name: 'Chatty.exe', count: 3 }], failedTasks: [{ name: 'Nightly backup' }], antivirus: { realtime: true, signatureAgeDays: 0 }, firewallOff: [], uptimeDays: 16.2, pendingReboot: true };
    this.items = [['user', 'Steam', '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent', true], ['user', 'Chatty', `"${H}\\AppData\\Local\\Chatty\\Chatty.exe" --hidden`, true], ['user', 'Music', `"${H}\\AppData\\Roaming\\Music\\Music.exe"`, true], ['user', 'BrowserAutoLaunch_7F3A90C1D2E4B5A6', '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --no-startup-window', true, 'Google Chrome'], ['folder', 'Ollama.lnk', `"${H}\\AppData\\Local\\Programs\\Ollama\\ollama app.exe"`, true], ['task', 'photo-sync', 'pythonw.exe "D:\\projects\\photo-sync\\sync.pyw"', true], ['machine', 'Mesh VPN', '"C:\\Program Files\\Mesh\\mesh.exe"', true], ['user', 'Old printer tool', '"C:\\Program Files\\Printer\\status.exe"', true, '', true], ['machine', 'SecurityHealth', 'C:\\Windows\\system32\\SecurityHealthSystray.exe', true], ['task', 'Transcriber', 'node server.js', true], ['user', 'Cloud drive', '"C:\\Program Files\\Cloud\\cloud.exe"', false]].map(([source, name, command, enabled, product, gone]) => ({ source, name, command, enabled, ...(product ? { product } : {}), ...(gone ? { gone } : {}) }));
    this.upd = [['Git', 'Git.Git', '2.55.0', '2.56.1'], ['Node.js', 'OpenJS.NodeJS.LTS', '24.19.0', '24.22.3'], ['Google Chrome', 'Google.Chrome', '149.0.1', '149.0.4'], ['7-Zip', '7zip.7zip', '26.01', '26.03']].map(([name, id, from, to]) => ({ name, id, from, to, source: 'winget' }));
    const now = Date.now(); this.health = { at: new Date(now - 600000).toISOString(), raw: this.raw }; this.updates = { at: new Date(now - 7200000).toISOString(), ok: true, canInstall: true, items: this.upd };
    const c = scanC(); c.at = new Date(now - 2 * DAY).toISOString(); c.prevAt = new Date(now - 9 * DAY).toISOString(); c.grew = [{ path: `${H}\\.ollama\\models`, name: '.ollama › models', grew: 18.3 * GB }, { path: `${H}\\Videos\\Screen recordings`, grew: 9.7 * GB }, { path: `${H}\\AppData\\Local\\pip\\cache`, name: 'pip › cache', grew: 2.2 * GB }]; const d = scanD(); d.at = c.at; d.grew = []; this.scans = { 'C:\\': c, 'D:\\': d };
    this.left = new Map(TARGETS.map((t) => [t[0], t[1] * GB])); this.binC = 3.2 * GB; this.copyLog = { photos: { at: new Date(now - 2 * DAY).toISOString(), okAt: new Date(now - 2 * DAY).toISOString(), ok: true, copied: 214 } };
    for (let i = 60; i > 0; i--) { const w = Math.sin(i / 7) * 1500; this.memHistory.push({ t: now - i * 60000, used: 38000 + w, total: 65536, util: 20, owners: { ComfyUI: 5200, 'Google Chrome': 5900 + w / 3, 'Lecture transcriber': 3100, 'train.py (python)': i < 25 ? 2400 : 0, 'VS Code': 1900, Windows: 1800, Chatty: 1150 } }); }
    this.portBook = Object.fromEntries(['8000|transcriber', '11434|ollama', '445|system', '27036|steam'].map((k) => [k, { at: new Date(now - 5 * DAY).toISOString(), ok: true }]));
  }
  observe(x) {
    this.hub.snap.processes = demoProcesses().filter((p) => !this.ended?.has(p.name)); const st = x.statuses; for (const [id, pid] of [['transcriber', 9000], ['comfyui', 9001], ['ollama', 9002]]) if (st[id]?.up) st[id].pids = [pid];
    this.hub.snap.listen = [{ addr: '0.0.0.0', port: 445, pid: 4 }, { addr: '0.0.0.0', port: 27036, pid: 3100 }, { addr: '0.0.0.0', port: 8000, pid: 9000 }, { addr: '100.100.1.2', port: 11434, pid: 9002 }, { addr: '0.0.0.0', port: 6006, pid: 3300 }]; super.observe(x);
  }
  brief() { return { ...super.brief(), cpuBy: [{ name: 'train.py (python)', pct: 14.6 }, { name: 'Google Chrome', pct: 5.2 }, { name: 'ComfyUI', service: 'comfyui', pct: 3.1 }], gpuBy: { 0: this.hub.sim?.comfyBusy ? [{ name: 'ComfyUI', service: 'comfyui', pct: 78 }, { name: 'Lecture transcriber', service: 'transcriber', pct: 11 }] : [{ name: 'Lecture transcriber', service: 'transcriber', pct: 24 }, { name: 'Google Chrome', pct: 6.5 }, { name: 'ComfyUI', service: 'comfyui', pct: 2.2 }], 1: [{ name: 'Ollama', service: 'ollama', pct: 28 }] } }; }
  alerts() { return []; }
  dueScan() { return Promise.resolve(); } dueUpdates() { return Promise.resolve(); } dueCopies() { return Promise.resolve(); }
  verdict(p) { const g = guard(p, { platform: 'win32', home: H, env: {}, projects: this.hub.projects, services: this.serviceList() }); return g.ok ? { can: true, warnings: g.warnings } : { can: false, why: g.code, by: g.by }; }
  scan(root) { const j = this.job('scan', root, async (job) => { for (let i = 1; i <= 5; i++) { job.progress = `${i * 60} GB`; await new Promise((r) => setTimeout(r, 500)); } this.scans[root].at = new Date().toISOString(); return { ok: true, message: `${Math.round(this.scans[root].total / GB)} GB` }; }); return { ok: true, job: j.id }; }
  async copiesOf(root) { return root === 'C:\\' ? [{ code: 'unpacked', name: 'course material', bytes: 1.9 * GB, keep: `${H}\\Desktop\\course material`, extra: [`${H}\\Desktop\\course material.zip`] }] : [{ code: 'same', name: 'raw-footage.mkv', bytes: 88 * GB, keep: 'D:\\Videos\\raw-footage.mkv', extra: ['D:\\Videos\\copy of raw-footage.mkv'] }].filter(() => this.scans[root].big.length > 1); }
  async cleanupView() { return { targets: TARGETS.filter(([id]) => this.left.get(id) > 0).map(([id, , count, minAgeDays = 0, busy = null]) => ({ id, bytes: this.left.get(id), count, kept: 2, minAgeDays, busy, top: [] })), bins: this.binC ? [{ drive: 'C', bytes: this.binC, items: 41 }] : [] }; }
  async planTrash({ paths, forever }) {
    const items = []; const blocked = []; for (const p of paths || []) { const v = this.verdict(p); if (!v.can) { blocked.push({ path: p, code: v.why, by: v.by }); continue; } let hit = null; for (const s of Object.values(this.scans)) { const n = index(s).node.get(p); const f = s.big.find((x) => x[0] === p); if (n) hit = { bytes: n[1], files: n[2] }; else if (f) hit = { bytes: f[1], files: 1 }; } if (hit) items.push({ path: p, ...hit, warnings: v.warnings }); else blocked.push({ path: p, code: 'missing' }); }
    if (!items.length) return { error: 'blocked', blocked }; const cap = (items[0].path[0] === 'C' ? 24000 : 48000) * MB; if (!forever && items.some((i) => i.bytes >= cap)) return { error: 'too-big-for-bin', bytes: items[0].bytes, capacity: cap, drive: items[0].path[0] };
    return { payload: { items }, preview: { items, blocked, notes: [], bytes: items.reduce((a, i) => a + i.bytes, 0), files: 1, irreversible: Boolean(forever) } };
  }
  async runTrash({ items }) { let freed = 0; for (const i of items) { freed += i.bytes; for (const s of Object.values(this.scans)) forget(s, i.path); } return { ok: true, freed, failed: [], message: 'demo' }; }
  async planClean({ ids }) { const l = TARGETS.filter(([id, , , , busy]) => ids?.includes(id) && !busy && this.left.get(id)); if (!l.length) return { error: 'already-clean' }; return { payload: { ids: l.map((x) => x[0]), targets: l.map((x) => ({ id: x[0] })) }, preview: { groups: l.map(([id, , count]) => ({ id, bytes: this.left.get(id), count, kept: 2, items: [{ path: `${H}\\AppData\\Local\\${id}\\cache-a`, bytes: this.left.get(id) * 0.6 }, { path: `${H}\\AppData\\Local\\${id}\\cache-b`, bytes: this.left.get(id) * 0.2 }] })), skipped: [], bytes: l.reduce((a, x) => a + this.left.get(x[0]), 0), rebuildable: true } }; }
  async runClean({ ids }) { let freed = 0; for (const id of ids) { freed += this.left.get(id); this.left.set(id, 0); } return { ok: true, freed, skipped: 2, message: 'demo' }; }
  async planBin() { return { payload: { drive: 'C' }, preview: { drive: 'C', bytes: this.binC, files: 41, irreversible: true } }; }
  async run(id, o) { const p = this.plans.plans.get(id); const r = await super.run(id, o); if (r.ok && p?.kind === 'bin') this.binC = 0; return r; }
  async runEnd({ list }) { (this.ended ||= new Set()).add(list[0].name); return { ok: true, left: 0, message: 'closed' }; }
  async runUpdate({ items }) { this.upd = this.upd.filter((u) => !items.some((i) => i.id === u.id)); await this.refreshUpdates(); return { ok: true, message: `${items.length} updated` }; }
  copies() { return super.copies().map((b) => ({ ...b, sameDisk: false })); }
  async planCopy({ id }) { const b = this.copies().find((x) => x.id === id); if (!b) return { error: 'gone' }; return { payload: { id }, preview: { name: b.name, from: b.from, to: b.to, files: 37, bytes: 412 * MB, replaced: 2, total: 52000, list: [{ path: '2026\\12\\IMG_0412.jpg', bytes: 6 * MB }, { path: '2026\\12\\IMG_0413.jpg', bytes: 5 * MB }], sameDisk: false } }; }
  async runCopyJob({ id }) { const at = new Date().toISOString(); this.copyLog[id] = { at, okAt: at, ok: true, copied: 37 }; return { ok: true, copied: 37, message: '37 files' }; }
}
