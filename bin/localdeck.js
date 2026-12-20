#!/usr/bin/env node
// LocalDeck command line.
//   localdeck serve            run the dashboard
//   localdeck check            one collection pass, printed as text (exit 1 on errors)
//   localdeck init             write a starter config with a fresh login token
//   localdeck mcp              MCP server over stdio (talks to the running dashboard)
//   localdeck token            print the login token
//   localdeck demo             run with made-up data (no config, no login) to try it out
//   localdeck export           print localdeck.json for repofolio (or --out file)
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, validate, newToken, resolveConfigPath, DEFAULTS } from '../src/config.js';

const args = process.argv.slice(2);
const cmd = args[0] || 'serve';
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

async function main() {
  if (cmd === 'init') return init();
  if (cmd === 'demo') { const { runDemo } = await import('../src/demo.js'); return runDemo({ port: Number(opt('port')) || 8899 }); }
  if (cmd === '--version' || cmd === 'version') { console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); return; }
  const config = loadConfig(opt('config'));
  const errors = validate(config);
  if (errors.length) { console.error(`config ${config.__file}:\n  ${errors.join('\n  ')}`); process.exit(2); }
  if (cmd === 'token') { console.log(config.auth.token || '(no token set; run localdeck init)'); return; }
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
  const hub = new Hub(config);
  hub.assistant = await createAssistant({ config, hub });
  const rebuildAssistant = async () => { hub.assistant = await createAssistant({ config, hub }); };
  const server = createServer({ hub, config, rebuildAssistant });
  await hub.start();
  if (config.proxy?.ollama?.enabled) {
    const { createOllamaProxy } = await import('../src/gpu/proxy.js');
    const px = config.proxy.ollama;
    createOllamaProxy({ hub, config }).listen(px.port, px.host || '127.0.0.1', () => console.log(`Ollama proxy on http://${px.host || '127.0.0.1'}:${px.port} -> ${px.upstream}`));
  }
  server.listen(config.server.port, config.server.host, () => console.log(`LocalDeck on http://${config.server.host}:${config.server.port}  (config ${config.__file})`));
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

function init() {
  const file = resolveConfigPath(opt('config'));
  if (fs.existsSync(file) && !args.includes('--force')) { console.error(`${file} exists (use --force to overwrite)`); process.exit(2); }
  const example = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'config.example.json');
  const base = fs.existsSync(example) ? JSON.parse(fs.readFileSync(example, 'utf8')) : { server: DEFAULTS.server, services: [] };
  base.auth = { token: newToken() };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(base, null, 2) + '\n');
  console.log(`wrote ${file}\nlogin token: ${base.auth.token}`);
}

main().catch((e) => { console.error(e.stack || e); process.exit(1); });
