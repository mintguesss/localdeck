// Tests for discovery, AI usage and keys, per-project AI scan, unload presets,
// the Ollama proxy helpers, repofolio join, settings masking and the POSIX/AMD/Apple parsers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CallLog, guessProvider } from '../src/ai/calls.js';
import { KeyStore } from '../src/ai/keys.js';
import { scanProject } from '../src/ai/scan.js';
import { parseYaml } from '../src/util/yaml.js';
import { parseWindowText, digestText } from '../src/ai/helpers.js';
import { resolveUnload, unloadService } from '../src/gpu/unload.js';
import { estimateMB } from '../src/gpu/proxy.js';
import { repoOf, joinProjects } from '../src/repofolio.js';
import { splitCmd, parseDockerPs, candidatesFromProjectFiles, candidatesFromSnapshot } from '../src/discover.js';
import { maskedChannels, unmaskChannels } from '../src/server/routes-extra.js';
import { summarize, pollPeer } from '../src/peers.js';
import { parsePs, parseSs, parseLsof, parseDf, parseSystemctlShow, parseLaunchctlList } from '../src/platform/posix.js';
import { parseRocmJson, parseIoreg } from '../src/collectors/gpu.js';

const made = []; process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* in use */ } });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-test-')); made.push(d); return d; };

// ---------- AI call log ----------
test('call log: no content or token fields, per-project summary, persistence, cap', () => {
  const dir = tmp();
  const L = new CallLog({ stateDir: dir });
  const c = L.add({ source: 'api', model: 'claude-sonnet-5-5', project: 'a', inTok: 1000, prompt: 'secret', ms: 812.4 });
  assert.deepEqual(Object.keys(c).sort(), ['at', 'model', 'ms', 'ok', 'project', 'provider', 'source']);
  assert.equal(c.provider, 'anthropic'); assert.equal(c.ms, 812);
  L.add({ source: 'ollama-proxy', provider: 'local', model: 'qwen3:8b', project: 'a', ok: false, error: 'boom' });
  L.add({ source: 'api', model: 'gpt-5-mini', project: 'b' });
  const s = L.summary({ days: 7 });
  assert.equal(s.recent.length, 3); assert.equal(s.recent[0].model, 'gpt-5-mini');
  const a = s.projects.find((p) => p.project === 'a');
  assert.deepEqual(a.providers.sort(), ['anthropic', 'local']); assert.equal(a.failed, 1);
  L.save();
  assert.equal(new CallLog({ stateDir: dir }).calls.length, 3);
  for (let i = 0; i < 600; i++) L.add({ model: 'm' });
  assert.equal(L.calls.length, 500);
  assert.equal(guessProvider('gpt-5-mini'), 'openai'); assert.equal(guessProvider('claude-haiku-5-5'), 'anthropic'); assert.equal(guessProvider('qwen3:8b'), 'local');
});

// ---------- keys ----------
test('key store: env keys win and are never returned', () => {
  const dir = tmp();
  const env = { OPENAI_API_KEY: 'sk-env-123456789' };
  const K = new KeyStore({ stateDir: dir, env });
  assert.equal(K.set('openai', 'sk-other-123456789').ok, false);
  assert.equal(K.set('anthropic', 'short').ok, false);
  assert.equal(K.set('anthropic', 'sk-ant-abcdefghijkl').ok, true);
  const list = K.list();
  const a = list.find((x) => x.id === 'anthropic');
  assert.equal(a.source, 'localdeck'); assert.equal(a.hint, '…ijkl');
  assert.equal(list.find((x) => x.id === 'openai').source, 'env');
  assert.ok(!JSON.stringify(list).includes('sk-ant-abcdefghijkl'));
  const K2 = new KeyStore({ stateDir: dir, env: {} });
  assert.equal(K2.list().find((x) => x.id === 'anthropic').present, true);
  assert.equal(K2.remove('anthropic').ok, true);
  assert.equal(new KeyStore({ stateDir: dir, env: {} }).list().find((x) => x.id === 'anthropic').present, false);
});

// ---------- per-project AI scan ----------
test('scan: manifests and imports count, string mentions do not', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { '@anthropic-ai/sdk': '^1' } }));
  fs.writeFileSync(path.join(dir, '.env.example'), 'GEMINI_API_KEY=\n');
  fs.writeFileSync(path.join(dir, '.env'), 'OPENAI_API_KEY=real-secret\n');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), "const model = 'claude-opus-5-5';\nconst note = 'we do not use openai here';\n");
  const r = await scanProject(dir);
  const ids = r.providers.map((p) => p.id).sort();
  assert.deepEqual(ids, ['anthropic', 'google']);
  assert.ok(r.providers.find((p) => p.id === 'anthropic').models.includes('claude-opus-5-5'));
});

test('yaml subset', () => {
  const y = parseYaml('# c\nname: x\nlocaldeck:\n  id: web\n  ports: [3000, 3001]\n  startup:\n    type: pm2\n    name: web\n  tags:\n    - a\n    - "b c"\n  optional: true\n');
  assert.deepEqual(y.localdeck.ports, [3000, 3001]);
  assert.equal(y.localdeck.startup.type, 'pm2');
  assert.deepEqual(y.localdeck.tags, ['a', 'b c']);
  assert.equal(y.localdeck.optional, true);
});

// ---------- discovery ----------
test('discovery: .project.yml block and listening ports', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '.project.yml'), 'localdeck:\n  id: notes\n  ports: [8790]\n  health: http://127.0.0.1:8790/health\n');
  const c = candidatesFromProjectFiles([{ id: 'notes-dir', path: dir }], []);
  assert.equal(c.length, 1); assert.equal(c[0].service.id, 'notes'); assert.deepEqual(c[0].service.ports, [8790]);
  assert.equal(candidatesFromProjectFiles([{ id: 'n', path: dir }], [{ id: 'notes' }]).length, 0);

  const snap = { processes: [{ pid: 10, ppid: 1, name: 'node.exe', cmd: `node server.js --port 4100`, exe: 'C:\\n\\node.exe' }, { pid: 11, ppid: 1, name: 'svchost.exe', cmd: 'svchost' }], listen: [{ addr: '127.0.0.1', port: 4100, pid: 10 }, { addr: '0.0.0.0', port: 135, pid: 11 }], gpuProcesses: [] };
  const s = candidatesFromSnapshot({ snap, services: [], projects: [], startupLinks: [], tasks: [], pm2: [], docker: [] });
  assert.equal(s.length, 1); assert.deepEqual(s[0].service.ports, [4100]);
  assert.equal(candidatesFromSnapshot({ snap, services: [{ id: 'x', ports: [4100] }], projects: [], startupLinks: [], tasks: [], pm2: [], docker: [] }).length, 0);
});

test('splitCmd and docker ps', () => {
  assert.deepEqual(splitCmd('"C:\\Program Files\\node.exe" server.js --x ""'), ['C:\\Program Files\\node.exe', 'server.js', '--x', '']);
  const d = parseDockerPs('{"Names":"pg","Image":"postgres:17","State":"running","Ports":"0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp"}\n');
  assert.deepEqual(d, [{ name: 'pg', image: 'postgres:17', state: 'running', ports: [5432] }]);
});

// ---------- window parser & digest ----------
test('one-sentence windows', () => {
  const services = [{ id: 'nobook', name: 'nobook', gpu: {} }, { id: 'comfyui', name: 'ComfyUI', gpu: {} }];
  const a = parseWindowText('週三下午兩點到五點 nobook', services);
  assert.equal(a.ok, true); assert.deepEqual(a.window.days, ['wed']); assert.equal(a.window.start, '14:00'); assert.equal(a.window.end, '17:00'); assert.equal(a.window.for, 'nobook');
  const b = parseWindowText('weekdays 9-11am comfyui', services);
  assert.deepEqual(b.window.days, ['mon', 'tue', 'wed', 'thu', 'fri']); assert.equal(b.window.start, '09:00'); assert.equal(b.window.end, '11:00');
  const c = parseWindowText('週五 nobook', services);
  assert.equal(c.ok, false); assert.ok(c.missing.includes('time'));
});

test('digest text skips optional services', () => {
  const t = digestText({ host: 'box', down: [], flaky: [], crashes: 0, peakMB: 1000, totalMB: 2000, preemptions: 0, ai: null, disks: [{ name: 'C', freeGB: 50 }], alerts: [] }, 'zh-TW');
  assert.match(t, /服務全部正常/); assert.match(t, /C: 50 GB/);
});

// ---------- unload presets ----------
test('unload presets resolve and call the right endpoint', async () => {
  assert.deepEqual(resolveUnload({ ports: [8188], gpu: { unload: 'comfyui' } }), { kind: 'http', method: 'POST', url: 'http://127.0.0.1:8188/free', body: { unload_models: true, free_memory: true } });
  assert.equal(resolveUnload({ gpu: { unload: 'sd-webui' } }).url, 'http://127.0.0.1:7860/sdapi/v1/unload-checkpoint');
  assert.deepEqual(resolveUnload({ gpu: { unload: 'lmstudio' } }), { kind: 'argv', argv: ['lms', 'unload', '--all'] });
  assert.ok(resolveUnload({ gpu: { unload: 'nope' } }).error);
  assert.equal(resolveUnload({ url: 'http://x:1/', gpu: { unload: { http: { path: '/u' } } } }).url, 'http://x:1/u');
  const calls = [];
  const r = await unloadService({ ports: [5000], gpu: { unload: 'textgen-webui' } }, { fetchImpl: async (u, o) => { calls.push([u, o.method]); return { ok: true, status: 200 }; } });
  assert.equal(r.ok, true); assert.deepEqual(calls, [['http://127.0.0.1:5000/v1/internal/model/unload', 'POST']]);
});

// ---------- proxy helpers ----------
test('ollama proxy: VRAM estimate', () => {
  assert.equal(estimateMB(0), 4000);
  assert.equal(estimateMB(5 * 1048576 * 1000, 4096), Math.round(5000 * 1.1 + 300 + 512));
});

// ---------- repofolio ----------
test('repofolio join by GitHub remote', () => {
  assert.equal(repoOf('https://github.com/Owner/Repo.git'), 'owner/repo');
  assert.equal(repoOf('git@github.com:owner/repo.git'), 'owner/repo');
  assert.equal(repoOf('https://gitlab.com/a/b'), null);
  const j = joinProjects([{ id: 'p', git: { remote: 'https://github.com/o/r' } }, { id: 'q', git: {} }], { repos: [{ fullName: 'O/R', stars: 3 }] });
  assert.deepEqual(Object.keys(j), ['p']); assert.equal(j.p.stars, 3);
});

// ---------- settings masking & peers ----------
test('notification secrets are masked and kept on save', () => {
  const prev = [{ type: 'telegram', botToken: '123456:ABCDEFG', chatId: '42' }, { type: 'ntfy', topic: 't', tokenEnv: 'NTFY_TOKEN' }];
  const m = maskedChannels(prev);
  assert.ok(m[0].botToken.startsWith('••••')); assert.ok(m[0].botToken.endsWith('DEFG')); assert.equal(m[1].tokenEnv, 'NTFY_TOKEN');
  const back = unmaskChannels(m, prev);
  assert.equal(back[0].botToken, '123456:ABCDEFG');
  assert.equal(unmaskChannels([{ ...m[0], botToken: 'new-token' }], prev)[0].botToken, 'new-token');
});

test('peer summary', () => {
  const s = summarize('nas', 'https://nas', { host: 'nas', platform: 'linux', gpu: null, cpuPct: 5, memPct: 50, servicesUp: 1, servicesTotal: 2, down: ['b'], alerts: 1 });
  assert.equal(s.ok, true); assert.equal(s.gpu, null); assert.equal(s.full, false); assert.deepEqual(s.services, { up: 1, total: 2, down: ['b'] });
});

test('peers: the read-only token is enough, and each failure is named', async () => {
  const w = { host: 'nas', platform: 'linux', gpu: 'Card', vramUsedMB: 10, vramTotalMB: 20, gpuUtilPct: 3, cpuPct: 5, servicesUp: 2, servicesTotal: 2, down: [], alerts: 0 };
  const asked = [];
  const box = async (url, { headers }) => { // a LocalDeck: READ opens the status, LOGIN opens everything
    const p = new URL(url).pathname; const tok = (headers.authorization || '').slice(7); asked.push(`${tok} ${p}`);
    return tok === 'LOGIN' || (tok === 'READ' && p === '/api/widget') ? Response.json(p === '/api/widget' ? w : []) : Response.json({ error: 'login required' }, { status: 401 });
  };
  const url = 'https://nas.example:8800/';
  const read = await pollPeer({ name: 'nas', url, token: 'READ' }, box);
  assert.equal(read.ok, true); assert.equal(read.full, false); assert.equal(read.url, 'https://nas.example:8800'); assert.deepEqual(read.gpu, { name: 'Card', usedMB: 10, totalMB: 20, utilPct: 3 });
  assert.equal((await pollPeer({ name: 'nas', url, token: 'LOGIN' }, box)).full, true);
  asked.length = 0; assert.equal((await pollPeer({ name: 'nas', url, token: 'LOGIN' }, box)).full, true); assert.deepEqual(asked, ['LOGIN /api/widget']); // which kind it is was asked once
  assert.equal((await pollPeer({ name: 'nas', url, token: 'OLD' }, box)).code, 'rejected');
  assert.equal((await pollPeer({ name: 'nas', url }, async () => { throw new TypeError('fetch failed'); })).code, 'silent');
  assert.equal((await pollPeer({ name: 'nas', url }, async () => new Response('', { status: 502 }))).code, 'http');
  assert.equal((await pollPeer({ name: 'nas', url }, async () => new Response('<html>'))).code, 'other');
});

// ---------- POSIX & other GPUs ----------
test('posix parsers: ps, ss, lsof, df, systemctl, launchctl', () => {
  const ps = parsePs('    1     0  1024 /sbin/init splash\n  812     1 204800 /usr/bin/node /srv/app/server.js --port 3000\n', '    1 systemd\n  812 node\n'); const app = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'; const mac = parsePs(`   90     1 1024 ${app} --type=x\n   91     1 1024 -zsh\n`, `   90 ${app}\n   91 -zsh\n`); assert.deepEqual([mac[0].name, mac[0].exe, mac[0].cmd, mac[1].name, mac[1].exe], ['Google Chrome', app, `${app} --type=x`, '-zsh', null]); assert.equal(parsePs('5 1 10 /usr/bin/cat x')[0].name, 'cat', 'without the second list'); assert.equal(parsePs('5 1 10 /usr/bin/node a.js', '5 MainThread')[0].name, 'node'); assert.equal(parsePs('5 1 10 node a.js', '5 MainThread', () => '/opt/my apps/node')[0].exe, '/opt/my apps/node');
  assert.deepEqual(ps[1], { pid: 812, ppid: 1, name: 'node', exe: '/usr/bin/node', cmd: '/usr/bin/node /srv/app/server.js --port 3000', wsMB: 200 });
  const ss = parseSs('LISTEN 0      511        127.0.0.1:8800      0.0.0.0:*    users:(("node",pid=812,fd=21))\nLISTEN 0 4096 [::]:22 [::]:*\n');
  assert.deepEqual(ss, [{ addr: '127.0.0.1', port: 8800, pid: 812 }, { addr: '::', port: 22, pid: null }]);
  assert.deepEqual(parseLsof('p812\nf21\nn127.0.0.1:8800\np90\nn*:5000\n'), [{ addr: '127.0.0.1', port: 8800, pid: 812 }, { addr: '0.0.0.0', port: 5000, pid: 90 }]);
  const df = parseDf('Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/nvme0n1p2 488245288 200000000 288245288 41% /\ntmpfs 8000000 0 8000000 0% /run\n/dev/sda1 976762584 500000000 476762584 52% /data\n');
  assert.deepEqual(parseDf('Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s1s1 482797652 10485760 209715200 5% /\n/dev/disk3s5 482797652 240000000 209715200 54% /System/Volumes/Data\n/dev/disk5s1 976000000 100000000 876000000 11% /Volumes/Backup\n').map((d) => [d.name, d.usedGB, d.freeGB]), [['/', 260.4, 200], ['/Volumes/Backup', 95.4, 835.4]], 'a Mac has one disk, not two');
  assert.deepEqual(df.map((d) => d.name), ['/', '/data']);
  const sc = parseSystemctlShow('Id=web.service\nLoadState=loaded\nActiveState=active\nUnitFileState=enabled\n\nId=gone.service\nLoadState=not-found\nActiveState=inactive\nUnitFileState=\n');
  assert.deepEqual(sc, [{ name: 'web.service', exists: true, state: 'Running', enabled: true }, { name: 'gone.service', exists: false, state: 'inactive', enabled: false }]);
  const lc = parseLaunchctlList('PID\tStatus\tLabel\n512\t0\tdev.localdeck\n-\t78\tcom.example.job\n');
  assert.equal(lc.get('dev.localdeck').state, 'Running'); assert.equal(lc.get('com.example.job').lastResult, 78);
});

test('AMD rocm-smi and Apple ioreg', () => {
  const amd = parseRocmJson(JSON.stringify({ card0: { 'Card Series': 'Radeon RX 7900 XTX', 'VRAM Total Memory (B)': String(24 * 1073741824), 'VRAM Total Used Memory (B)': String(3 * 1073741824), 'GPU use (%)': '17', 'Temperature (Sensor edge) (C)': '45.0', 'Average Graphics Package Power (W)': '60.0' }, system: {} }));
  assert.deepEqual(amd, [{ index: 0, vendor: 'amd', name: 'Radeon RX 7900 XTX', totalMB: 24576, usedMB: 3072, utilPct: 17, tempC: 45, powerW: 60, powerLimitW: null }]);
  const apple = parseIoreg('"model" = "Apple M3 Max"\n "PerformanceStatistics" = {"Device Utilization %"=23,"In use system memory"=2147483648}', 64 * 1073741824);
  assert.equal(apple[0].name, 'Apple M3 Max'); assert.equal(apple[0].usedMB, 2048); assert.equal(apple[0].totalMB, 49152); assert.equal(apple[0].unified, true);
  assert.deepEqual(parseIoreg('nothing', 1), []);
});

// ---------- proxy end to end, with a fake Ollama and a fake scheduler ----------
import http from 'node:http';
import { createOllamaProxy } from '../src/gpu/proxy.js';

test('ollama proxy: leases before loading, refuses when the GPU is reserved, logs the call', async () => {
  const upstream = http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen3:8b', size: 5e9 }] }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [] }));
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.write('{"response":"hi","done":false}\n');
    res.end('{"done":true,"prompt_eval_count":7,"eval_count":9}\n');
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const leases = []; const released = []; const added = []; let deny = false;
  const hub = {
    services: [], state: { gpu: null, statuses: {} }, audit() {},
    calls: { add: (e) => added.push(e) },
    scheduler: {
      requestLease: async (req) => { leases.push(req); return deny ? { decision: 'deny', reason: 'lecture window' } : { decision: 'grant', lease: { id: 'L1' } }; },
      releaseLease: (id) => released.push(id),
    },
  };
  const proxy = createOllamaProxy({ hub, config: { proxy: { ollama: { upstream: `http://127.0.0.1:${upstream.address().port}`, waitSec: 0 } } }, logger: { warn() {} } });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${proxy.address().port}/api/generate`;
  try {
    const ok = await fetch(url, { method: 'POST', headers: { 'x-localdeck-project': 'notes' }, body: JSON.stringify({ model: 'qwen3:8b', prompt: 'hi' }) });
    assert.equal(ok.status, 200);
    assert.match(await ok.text(), /eval_count/);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(leases.length, 1); assert.ok(leases[0].mb > 5000);
    assert.deepEqual(released, ['L1']);
    assert.deepEqual(added.map((e) => [e.source, e.model, e.project, e.ok]), [['ollama-proxy', 'qwen3:8b', 'notes', true]]);
    deny = true;
    const no = await fetch(url, { method: 'POST', body: JSON.stringify({ model: 'qwen3:8b', prompt: 'hi' }) });
    assert.equal(no.status, 503);
    assert.match((await no.json()).error, /lecture window/);
  } finally { proxy.close(); upstream.close(); }
});
