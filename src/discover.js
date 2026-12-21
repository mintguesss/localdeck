// Service discovery: find programs that look like services but aren't in the
// config yet, and say how each one is started, so adding one is a click.
//
// Sources: listening ports (with the owning process tree), Windows Startup
// shortcuts and scheduled tasks, pm2, Docker containers, and a `localdeck:`
// block in a project's .project.yml (the same file repofolio reads).
import fs from 'node:fs';
import path from 'node:path';
import { run, isWindows, powershellJson } from './util/exec.js';
import { attribute, buildTree } from './services.js';
import { parseYaml } from './util/yaml.js';
import { slug } from './collectors/projects.js';

const SYSTEM = /^(system|idle|svchost|lsass|wininit|services|spoolsv|smss|csrss|winlogon|explorer|searchhost|msedge|chrome|firefox|onedrive|steam|discord|slack|teams|zoom|spotify|code|cursor|tailscaled|tailscale-ipn|nvcontainer|nvidia.*|ccsvchost|mdnsresponder|jhi_service|lghub.*|razer.*|armourycrate.*|msmpeng|nissrv|dashost|wudfhost|audiodg|sihost|rdpclip|vmms|vmcompute|com\.docker\..*|docker desktop|vpnkit.*|wslrelay|wslhost)(\.exe)?$/i;
const RUNTIMES = /^(node|python|pythonw|py|uvicorn|gunicorn|java|javaw|dotnet|deno|bun|ruby|php|php-cgi|go|nginx|caddy|ollama|ollama app|lms|llama-server|koboldcpp|text-generation-launcher|streamlit|jupyter.*|code-server|redis-server|postgres|mysqld|mongod)(\.exe)?$/i;
const SHELLS = /^(cmd|powershell|pwsh|conhost|windowsterminal|wt|bash|sh|zsh|fish|wscript|cscript|explorer|taskeng|taskhostw|svchost|services|wininit|launchd|systemd|init)(\.exe)?$/i;

const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Extra process names from config.discover: plain names or /regex/.
export function nameMatcher(list = []) {
  const parts = list.filter(Boolean).map((x) => { const m = String(x).match(/^\/(.+)\/$/); return m ? m[1] : esc(String(x).replace(/\.exe$/i, '')); });
  return parts.length ? new RegExp(`^(${parts.join('|')})(\\.exe)?$`, 'i') : null;
}

export function candidatesFromSnapshot({ snap, services, projects, startupLinks = [], tasks = [], pm2 = [], docker = [], discover = {}, selfPid = process.pid }) {
  const extraSkip = nameMatcher(discover.ignoreProcesses); const extraRun = nameMatcher(discover.runtimes);
  const SYSTEM_ = { test: (n) => SYSTEM.test(n) || Boolean(extraSkip?.test(n)) };
  const RUNTIMES_ = { test: (n) => RUNTIMES.test(n) || Boolean(extraRun?.test(n)) };
  const { owner, tree } = attribute(services, snap);
  const configuredPorts = new Set(services.flatMap((s) => s.ports || []));
  const projectDirs = projects.map((p) => ({ ...p, key: p.path.toLowerCase().replace(/\//g, '\\') })).sort((a, b) => b.key.length - a.key.length);
  const projectOf = (text) => { const t = String(text || '').toLowerCase().replace(/\//g, '\\'); return projectDirs.find((p) => t.includes(p.key + '\\') || t.endsWith(p.key)) || null; };
  const gpuByPid = new Map((snap.gpuProcesses || []).map((g) => [g.pid, g]));
  const byRoot = new Map();

  for (const l of snap.listen || []) {
    if (l.pid === selfPid || l.port >= 49152 || configuredPorts.has(l.port) || owner.has(l.pid)) continue;
    const p = tree.byPid.get(l.pid); if (!p || SYSTEM_.test(p.name || '')) continue;
    // climb to the outermost ancestor that is still part of the app (not a shell or the session)
    let root = p; let up = tree.byPid.get(p.ppid); let hops = 0;
    while (up && !SHELLS.test(up.name || '') && !SYSTEM_.test(up.name || '') && hops++ < 6) { root = up; up = tree.byPid.get(up.ppid); }
    const proj = projectOf(`${p.exe || ''} ${p.cmd || ''}`) || projectOf(`${root.exe || ''} ${root.cmd || ''}`);
    if (!proj && !RUNTIMES_.test(p.name || '')) continue;
    const key = proj ? `p:${proj.id}` : `r:${root.pid}`;
    if (!byRoot.has(key)) byRoot.set(key, { proj, root, procs: new Set(), ports: new Set() });
    const c = byRoot.get(key); c.ports.add(l.port); c.procs.add(l.pid);
  }

  const out = [];
  const taken = new Set(services.map((s) => s.id));
  const uniqueId = (base) => { let id = slug(base).slice(0, 40) || 'service'; let n = 2; while (taken.has(id)) id = `${slug(base).slice(0, 36)}-${n++}`; taken.add(id); return id; };

  for (const c of byRoot.values()) {
    const name = c.proj?.name || (c.root.name || '').replace(/\.exe$/i, '');
    const cmdText = `${c.root.exe || ''} ${c.root.cmd || ''}`;
    let vram = 0; for (const pid of c.procs) vram += gpuByPid.get(pid)?.dedicatedMB || 0;
    const svc = { id: uniqueId(name), name, ports: [...c.ports].sort((a, b) => a - b) };
    if (c.proj) { svc.project = c.proj.path; svc.match = [c.proj.path]; }
    svc.startup = guessStartup({ proj: c.proj, cmdText, startupLinks, tasks, pm2 }) || { type: 'none' };
    if (svc.startup.type === 'none' && c.root.cmd) svc.startup = { type: 'command', argv: splitCmd(c.root.cmd), cwd: c.proj?.path };
    if (vram > 300 || /ollama/i.test(name)) svc.gpu = gpuGuess(name, cmdText, vram);
    if (svc.ports.length) svc.health = { url: `http://127.0.0.1:${svc.ports[0]}/` };
    out.push({ source: 'port', reason: `listening on ${svc.ports.join(', ')}${c.proj ? ` from ${c.proj.name}` : ''}`, service: svc });
  }

  for (const d of docker) {
    if (services.some((s) => s.startup?.type === 'docker' && s.startup.container === d.name)) continue;
    const ports = d.ports.filter((p) => !configuredPorts.has(p));
    out.push({ source: 'docker', reason: `container ${d.name} (${d.image})${d.state !== 'running' ? `, ${d.state}` : ''}`,
      service: { id: uniqueId(d.name), name: d.name, ports, startup: { type: 'docker', container: d.name }, ...(ports.length ? { health: { url: `http://127.0.0.1:${ports[0]}/` } } : {}) } });
  }
  for (const p of pm2) {
    if (services.some((s) => s.startup?.type === 'pm2' && s.startup.name === p.name)) continue;
    if (out.some((o) => o.service.startup?.type === 'pm2' && o.service.startup.name === p.name)) continue;
    const proj = projectOf(p.cwd);
    out.push({ source: 'pm2', reason: `pm2 app ${p.name} (${p.status})`, service: { id: uniqueId(p.name), name: p.name, ...(proj ? { project: proj.path, match: [proj.path] } : {}), startup: { type: 'pm2', name: p.name } } });
  }
  return out;
}

// A project can describe its own service in .project.yml:
//   localdeck:
//     ports: [8790]
//     start: ["node", "server.js"]       # or a single command string
//     health: /healthz
//     gpu: { priority: 40, peakMB: 3000, preempt: stop-service }
export function candidatesFromProjectFiles(projects, services) {
  const out = []; const taken = new Set(services.map((s) => s.id));
  for (const p of projects) {
    const f = ['.project.yml', '.project.yaml'].map((n) => path.join(p.path, n)).find((x) => fs.existsSync(x));
    if (!f) continue;
    let y; try { y = parseYaml(fs.readFileSync(f, 'utf8')); } catch { continue; }
    const ld = y?.localdeck; if (!ld || typeof ld !== 'object') continue;
    const id = slug(ld.id || p.id);
    if (taken.has(id) || services.some((s) => s.project && path.resolve(s.project).toLowerCase() === p.path.toLowerCase())) continue;
    const ports = [].concat(ld.ports || ld.port || []).map(Number).filter(Boolean);
    const svc = { id, name: ld.name || p.name, project: p.path, match: [p.path], ports };
    if (ld.start) svc.startup = { type: 'command', argv: Array.isArray(ld.start) ? ld.start.map(String) : splitCmd(String(ld.start)), cwd: ld.cwd ? path.resolve(p.path, ld.cwd) : p.path };
    if (ld.health) svc.health = { url: String(ld.health).startsWith('http') ? ld.health : `http://127.0.0.1:${ports[0]}${ld.health.startsWith('/') ? '' : '/'}${ld.health}` };
    if (ld.log) svc.log = path.resolve(p.path, ld.log);
    if (ld.gpu) svc.gpu = { priority: Number(ld.gpu.priority ?? 30), peakMB: Number(ld.gpu.peakMB ?? ld.gpu.mb ?? 2000), preempt: ld.gpu.preempt || 'none', ...(ld.gpu.unload ? { unload: ld.gpu.unload } : {}) };
    out.push({ source: '.project.yml', reason: `declared in ${path.basename(f)}`, service: svc });
  }
  return out;
}

function guessStartup({ proj, cmdText, startupLinks, tasks, pm2 }) {
  const near = (s) => proj && String(s || '').toLowerCase().includes(proj.path.toLowerCase());
  const pm = pm2.find((x) => near(x.cwd) || (x.pid && cmdText.includes(String(x.script || '\0'))));
  if (pm) return { type: 'pm2', name: pm.name };
  const lnk = startupLinks.find((l) => near(l.cwd) || near(l.args) || near(l.target));
  if (lnk) return { type: 'startup-folder', file: lnk.file };
  const t = tasks.find((x) => near(x.cwd) || near(x.args) || near(x.exe));
  if (t) return { type: 'scheduled-task', task: t.name };
  return null;
}

function gpuGuess(name, cmd, vram) {
  const peak = Math.max(1000, Math.round(vram * 1.3 / 100) * 100);
  if (/ollama/i.test(name)) return { priority: 10, peakMB: Math.max(peak, 6000), preempt: 'ollama-unload' };
  if (/comfyui/i.test(cmd)) return { priority: 30, peakMB: peak, preempt: 'unload', unload: 'comfyui' };
  if (/stable-diffusion-webui|webui\.py|forge/i.test(cmd)) return { priority: 30, peakMB: peak, preempt: 'unload', unload: 'sd-webui' };
  if (/lm ?studio|lms/i.test(cmd)) return { priority: 20, peakMB: peak, preempt: 'unload', unload: 'lmstudio' };
  return { priority: 30, peakMB: peak, preempt: 'none' };
}

export function splitCmd(cmd) {
  const out = []; let cur = ''; let q = false; let any = false;
  for (const c of String(cmd)) {
    if (c === '"') { q = !q; any = true; continue; }
    if (/\s/.test(c) && !q) { if (cur || any) out.push(cur); cur = ''; any = false; continue; }
    cur += c;
  }
  if (cur || any) out.push(cur);
  return out;
}

// ---- probes that only run when the user opens discovery ----
export async function listPm2() {
  const r = isWindows ? await run('cmd.exe', ['/d', '/c', 'pm2', 'jlist'], { timeout: 15000 }) : await run('pm2', ['jlist'], { timeout: 15000 });
  if (!r.ok) return [];
  try { return JSON.parse(r.stdout.slice(r.stdout.indexOf('['))).map((p) => ({ name: p.name, pid: p.pid, status: p.pm2_env?.status, cwd: p.pm2_env?.pm_cwd, script: p.pm2_env?.pm_exec_path })); } catch { return []; }
}

export function parseDockerPs(text) {
  return text.trim().split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).map((d) => ({
    name: d.Names, image: d.Image, state: d.State || (String(d.Status).startsWith('Up') ? 'running' : 'exited'),
    ports: [...new Set([...String(d.Ports || '').matchAll(/(?:0\.0\.0\.0|\[::\]|127\.0\.0\.1|::):(\d+)->/g)].map((m) => Number(m[1])))],
  }));
}

export async function listDocker() {
  const r = await run('docker', ['ps', '-a', '--format', '{{json .}}'], { timeout: 15000 });
  return r.ok ? parseDockerPs(r.stdout) : [];
}

export async function listUserTasks() {
  if (!isWindows) return [];
  const r = await powershellJson(String.raw`@(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } | ForEach-Object { $a = $_.Actions | Select-Object -First 1; [pscustomobject]@{ name=$_.TaskName; exe=$a.Execute; args=$a.Arguments; cwd=$a.WorkingDirectory; state=[string]$_.State } }) | ConvertTo-Json -Compress`, { timeout: 30000 });
  return r.ok ? [].concat(r.data || []) : [];
}

export async function discover({ hub }) {
  const [pm2, docker, tasks] = await Promise.all([listPm2(), listDocker(), listUserTasks()]);
  const projects = hub.projects || [];
  const list = [
    ...candidatesFromProjectFiles(projects, hub.services),
    ...candidatesFromSnapshot({ snap: hub.snap, services: hub.services, projects, startupLinks: hub.snap.startup || [], tasks, pm2, docker, discover: hub.config.discover || {} }),
  ];
  // one candidate per project
  const seen = new Set();
  return list.filter((c) => { const k = c.service.project ? c.service.project.toLowerCase() : `${c.source}:${c.service.id}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export { buildTree };
