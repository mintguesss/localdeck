#!/usr/bin/env node
// LocalDeck command line.
//   localdeck serve            run the dashboard
//   localdeck check            one collection pass, printed as text (exit 1 on errors)
//   localdeck init             write a starter config with a fresh login token
//   localdeck mcp              MCP server over stdio (talks to the running dashboard)
//   localdeck hook <tool>      pass an AI tool's event on to the dashboard (used by its hooks)
//   localdeck token [--read]   print the login token (or the read-only token for widgets and /metrics)
//   localdeck tray             Windows: a tray icon with VRAM and service status
//   localdeck demo [--gpus 2]  run with made-up data (no config, no login) to try it out
//   localdeck export           print localdeck.json for repofolio (or --out file)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { guard } from '../src/update-guard.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if ((process.argv[2] || 'serve') === 'serve') guard(ROOT); // before anything of a new version is read: it may be broken
const { loadConfig, validate, newToken, resolveConfigPath, saveConfig, DEFAULTS } = await import('../src/config.js');

const args = process.argv.slice(2);
const cmd = args[0] || 'serve';
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

async function main() {
  if (cmd === 'init') return init();
  // First run with no config anywhere: write one (with fresh tokens) and carry on.
  if (cmd === 'serve' && !opt('config') && !process.env.LOCALDECK_TOKEN && !fs.existsSync(resolveConfigPath())) init({ quiet: true });
  if (cmd === 'demo') { const { runDemo } = await import('../src/demo.js'); return runDemo({ gpus: Number(opt('gpus')) || 1, port: Number(opt('port')) || 8899, host: opt('host') || process.env.LOCALDECK_HOST || '127.0.0.1' }); }
  if (cmd === '--version' || cmd === 'version') { console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); return; }
  const config = loadConfig(opt('config'));
  const errors = validate(config); // a broken dependsOn or mode is reported here, not half-applied
  if (errors.length) { console.error(`config ${config.__file}:\n  ${errors.join('\n  ')}`); process.exit(2); }
  if (cmd === 'token') { console.log((args.includes('--read') ? ensureReadToken(config) : config.auth.token) || '(no token set; run localdeck init)'); return; }
  if (cmd === 'tray') return tray(config);
  if (cmd === 'hook') { const { runHook } = await import('../src/agents/connect.js'); return runHook(config, String(args[1] || '')); }
  if (cmd === 'mcp') { const { runMcp } = await import('../src/mcp/server.js'); return runMcp(config); }
  const { Hub } = await import('../src/hub.js');
  if (cmd === 'check') return check(config, Hub);
  if (cmd === 'serve') return serve(config, Hub);
  if (cmd === 'export') return exportCmd(config, Hub);
  console.error(`unknown command ${cmd}`); process.exit(2);
}

async function serve(config, Hub) {
  if (!config.auth.token) { console.error('No auth.token in config. Run `localdeck init` first.'); process.exit(2); }
  const { createServer } = await import('../src/server/http.js');
  const { createAssistant } = await import('../src/ai/assistant.js');
  ensureReadToken(config);
  const hub = new Hub(config);
  hub.assistant = await createAssistant({ config, hub });
  const rebuildAssistant = async () => { hub.assistant = await createAssistant({ config, hub }); };
  // after an update: end, and let the scheduled task, systemd or launchd start the new files
  const restart = () => setTimeout(() => { hub.stop(); server.close(); process.exit(0); }, 800);
  const server = createServer({ hub, config, rebuildAssistant, restart }); hub.restart = restart;
  await hub.start();
  for (const kind of ['ollama', 'llamaswap']) {
    const px = config.proxy?.[kind]; if (!px?.enabled) continue;
    const { createModelProxy } = await import('../src/gpu/proxy.js');
    createModelProxy({ hub, config, kind }).listen(px.port, px.host || '127.0.0.1', () => console.log(`${kind} VRAM proxy on http://${px.host || '127.0.0.1'}:${px.port} -> ${px.upstream}`));
  }
  server.listen(config.server.port, config.server.host, () => console.log(`LocalDeck on http://${config.server.host}:${config.server.port}  (config ${config.__file})`));
  setTimeout(() => hub.autoUp.started(), 20000); // still here: this version starts
  const bye = () => { hub.stop(); server.close(); process.exit(0); };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
}

async function check(config, Hub) {
  const hub = new Hub(config, { logger: { warn: () => {}, error: console.error, log: () => {} } });
  if (process.platform === 'win32') { const { SnapshotWorker } = await import('../src/platform/windows.js'); hub.worker = new SnapshotWorker(); }
  await hub.tick();
  hub.worker?.stop();
  const s = hub.state; let bad = 0;
  const line = (tag, text) => { if (tag === 'ERR') bad++; console.log(`[${tag}] ${text}`); };
  if (s.gpu) console.log(`GPU ${s.gpu.name}: ${s.gpu.usedMB}/${s.gpu.totalMB} MB, ${s.gpu.utilPct}%`);
  for (const svc of config.services) {
    const st = s.statuses[svc.id];
    const tag = st.up ? 'OK ' : svc.optional ? '-- ' : 'ERR';
    line(tag, `${svc.name || svc.id}: ${st.up ? 'up' : 'down'}${st.vramMB ? `, ${st.vramMB} MB VRAM` : ''}; autostart ${st.autostart.type}${st.autostart.enabled === true ? ' on' : st.autostart.enabled === false ? ' off' : ''}`);
  }
  for (const e of s.exposure) line(e.level === 'error' ? 'ERR' : 'WARN', e.text);
  for (const a of s.alerts) if (!a.key.startsWith('down-') && !a.key.startsWith('rule-')) line(a.level === 'error' ? 'ERR' : 'WARN', `${a.title}: ${a.body}`);
  for (const d of s.drift) console.log(`[--] ${d.text}`);
  console.log(`free ports: ${s.freePorts.join(', ')}`);
  process.exitCode = bad ? 1 : 0;
}

async function exportCmd(config, Hub) {
  const { exportForRepofolio } = await import('../src/repofolio.js');
  const hub = new Hub(config, { logger: { warn: () => {}, error: console.error, log: () => {} } });
  if (process.platform === 'win32') { const { SnapshotWorker } = await import('../src/platform/windows.js'); hub.worker = new SnapshotWorker(); }
  await hub.tick(); await hub.refreshProjects();
  hub.worker?.stop();
  const text = JSON.stringify(exportForRepofolio(hub, { machine: config.export?.machine }), null, 2) + '\n';
  if (opt('out')) { fs.writeFileSync(opt('out'), text); console.error(`wrote ${opt('out')}`); } else process.stdout.write(text);
}

function init({ quiet = false } = {}) {
  const file = resolveConfigPath(opt('config'));
  if (fs.existsSync(file) && !args.includes('--force')) { console.error(`${file} exists (use --force to overwrite)`); process.exit(2); }
  // The example describes someone else's machine; a fresh config starts with no services and lets Discover fill it in.
  const base = { server: { ...DEFAULTS.server }, services: [], auth: { token: newToken(), readToken: newToken() } };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(base, null, 2) + '\n', { mode: 0o600 });
  console.log(`${quiet ? 'first run: ' : ''}wrote ${file}\nlogin token: ${base.auth.token}${quiet ? `\nopen http://127.0.0.1:${Number(process.env.LOCALDECK_PORT) || base.server.port}, log in with the token; a short setup follows` : ''}`);
}

// Configs written before the read-only token existed get one on the next start.
function ensureReadToken(config) {
  if (config.auth.readToken) return config.auth.readToken;
  if (config.demo) return '';
  saveConfig(config, { auth: { readToken: newToken() } });
  return config.auth.readToken;
}

function tray(config) {
  if (process.platform !== 'win32') { console.error('The tray icon is Windows-only for now. On Linux/macOS use /api/widget with any status-bar tool.'); process.exit(2); }
  const script = path.join(ROOT, 'scripts', 'tray-windows.ps1');
  const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script, '-Config', config.__file], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  console.log('LocalDeck tray started (look for the icon next to the clock).');
}

main().catch((e) => { console.error(e.stack || e); process.exit(1); });
