// Who is using the memory, in terms a person recognises: a browser's 35
// processes are one line, a Python program is named by its script, and what
// belongs to a service carries the service's name.
import path from 'node:path';

const NICE = { chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', brave: 'Brave', 'hd-player': 'BlueStacks', msmpeng: 'Windows Defender', explorer: 'Windows Explorer', code: 'VS Code', cursor: 'Cursor', claude: 'Claude', discord: 'Discord', steam: 'Steam', steamwebhelper: 'Steam', slack: 'Slack', spotify: 'Spotify', teams: 'Teams', 'ms-teams': 'Teams', onedrive: 'OneDrive', vmmemwsl: 'WSL / Docker', vmmem: 'WSL / Docker', 'com.docker.backend': 'Docker Desktop', 'docker desktop': 'Docker Desktop', msedgewebview2: 'WebView2' };
const WINDOWS = new Set(['system', 'registry', 'memory compression', 'secure system', 'smss', 'csrss', 'wininit', 'services', 'lsass', 'lsaiso', 'winlogon', 'svchost', 'dwm', 'fontdrvhost', 'sihost', 'ctfmon', 'taskhostw', 'runtimebroker', 'spoolsv', 'conhost', 'searchindexer', 'searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'audiodg', 'wudfhost', 'dllhost', 'wmiprvse', 'applicationframehost', 'securityhealthservice', 'idle', 'system idle process']);
// Ending these takes Windows (or the desktop session) down with them.
const NEVER = new Set([...WINDOWS, 'explorer', 'msmpeng', 'init', 'systemd', 'launchd', 'kernel_task', 'windowserver', 'loginwindow', 'gnome-shell', 'xorg', 'kwin_wayland', 'dbus-daemon']);
const HOSTS = new Set(['python', 'pythonw', 'python3', 'py', 'node', 'java', 'javaw', 'ruby', 'deno', 'bun', 'powershell', 'pwsh', 'dotnet']);

export const baseName = (n) => String(n || '').replace(/\.exe$/i, '');

export function scriptOf(cmd) {
  const args = String(cmd || '').match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, '')) || [];
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '-m') return args[i + 1] || null;
    if (/^-(encodedcommand|e|ec|enc|c|command)$/i.test(args[i])) return null;
    if (args[i].startsWith('-')) continue;
    const parts = args[i].split(/[\\/]/).filter(Boolean); const f = parts.at(-1);
    return /^(server|main|index|app|run|cli|start|__main__)\.\w+$/i.test(f) && parts.length > 1 ? `${parts.at(-2)}/${f}` : f;
  }
  return null;
}

// owner: pid -> { id, name } for processes that belong to a service
export function label(p, owner) {
  const o = owner?.get(p.pid); if (o) return { key: `svc:${o.id}`, name: o.name, service: o.id };
  const b = baseName(p.name); const low = b.toLowerCase();
  if (WINDOWS.has(low)) return { key: 'windows', name: process.platform === 'win32' ? 'Windows' : 'System', system: true };
  if (HOSTS.has(low.replace(/[\d.]+$/, ''))) { const s = scriptOf(p.cmd); if (s) return { key: `${low}:${s.toLowerCase()}`, name: `${s} (${b})` }; }
  return { key: low, name: NICE[low] || b };
}

export function groupApps(processes, owner) {
  const m = new Map();
  for (const p of processes || []) {
    const l = label(p, owner); const g = m.get(l.key) || { ...l, mb: 0, count: 0, pids: [], exe: null };
    g.mb += p.wsMB || 0; g.count++; g.pids.push(p.pid); if (!g.exe && p.exe) g.exe = p.exe;
    m.set(l.key, g);
  }
  return [...m.values()].sort((a, b) => b.mb - a.mb);
}

// ---------- what starts with the computer ----------
// The program a command runs, without its folder: "C:\\x y\\a.exe" -b is a.exe
export const programOf = (cmd) => (String(cmd).match(/^"([^"]+)"/)?.[1] || String(cmd).match(/^(.+?\.exe)\b/i)?.[1] || String(cmd).split(' ')[0]).split(/[\\/]/).pop().toLowerCase();
// What it takes now: every process of that program, and whatever else runs from its folder (Steam draws its windows with a program of its own)
export const homeOf = (cmd) => { const full = (String(cmd).match(/^"([^"]+)"/)?.[1] || String(cmd).match(/^(.+?\.exe)\b/i)?.[1] || '').toLowerCase(); return /^[a-z]:\\.+\\.+\\/.test(full) && !/^[a-z]:\\windows\\/.test(full) ? full.slice(0, full.lastIndexOf('\\') + 1) : ''; };
export function nowOf(cmd, processes) {
  const exe = programOf(cmd); const home = homeOf(cmd);
  return (processes || []).filter((p) => String(p.name).toLowerCase() === exe || (home && String(p.exe || '').toLowerCase().startsWith(home))).reduce((a, p) => a + (p.wsMB || 0), 0);
}
// ... and the script, for the ones that only run one
export const runsOf = (cmd) => { const s = String(cmd); return s.match(/([^\\/"\s]+\.(?:vbs|ps1|pyw?|[cm]?js|bat|cmd|sh))(?=["\s]|$)/i)?.[1] || s.match(/\s-m\s+([\w.]+)/)?.[1] || ''; };
// Some are listed under a name for machines: MicrosoftEdgeAutoLaunch_B020ED3C…, electron.app.X. What the program calls itself is better then.
export function startName(e) {
  const plain = e.title || String(e.name).replace(/\.lnk$/i, '').replace(/-S-1-5-[\d-]+$/, ''); if (!/[0-9a-f]{12,}|[0-9a-f]{8}-[0-9a-f]{4}-|^electron\.app\.|^com\.[\w-]+\.|AutoLaunch/i.test(plain)) return plain;
  const own = [e.product, e.desc].find((x) => x && !/Operating System/i.test(x)); return own || NICE[baseName(programOf(e.command)).toLowerCase()] || plain.replace(/^electron\.app\.|^com\.[\w-]+\./i, '').replace(/[_-]?\{?[0-9a-f]{12,}\}?.*$/i, '') || plain;
}

// LocalDeck itself, everything above it and everything it started.
export function ownTree(processes, selfPid = process.pid) {
  const by = new Map(processes.map((p) => [p.pid, p])); const out = new Set([selfPid]);
  for (let cur = by.get(by.get(selfPid)?.ppid), i = 0; cur && i < 20 && !out.has(cur.pid); i++, cur = by.get(cur.ppid)) out.add(cur.pid);
  const stack = [selfPid]; const seen = new Set();
  while (stack.length) { const id = stack.pop(); if (seen.has(id)) continue; seen.add(id); out.add(id); for (const p of processes) if (p.ppid === id) stack.push(p.pid); }
  return out;
}

// May this app be ended from the page? { ok } or { ok: false, code }
export function canEnd(group, processes, { selfPid = process.pid } = {}) {
  if (!group) return { ok: false, code: 'gone' };
  if (group.system || group.pids.some((pid) => pid <= 4)) return { ok: false, code: 'windows' };
  const by = new Map(processes.map((p) => [p.pid, p]));
  if (group.pids.some((pid) => NEVER.has(baseName(by.get(pid)?.name).toLowerCase()))) return { ok: false, code: 'windows' };
  if (group.service) return { ok: false, code: 'service', x: group.name };
  const own = ownTree(processes, selfPid); if (group.pids.some((pid) => own.has(pid))) return { ok: false, code: 'localdeck' };
  return { ok: true };
}

export const sameProgram = (a, b) => Boolean(a && b) && path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase();
