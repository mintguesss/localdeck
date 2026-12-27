// The whole program on Linux with several graphics cards. The cards are played
// by stand-ins for nvidia-smi and rocm-smi that answer the way the real tools
// do; everything after that (which program holds what on which card, where a
// new job goes, which card a program is started on) is the real thing.
// Meant for CI: it needs a Linux without either tool.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const has = (x) => { try { execFileSync('which', [x], { stdio: 'ignore' }); return true; } catch { return false; } };
if (process.platform !== 'linux' || has('nvidia-smi') || has('rocm-smi')) { console.log('skipped: only runs on a Linux without a graphics card tool'); process.exit(0); }
const ROOT = path.resolve(import.meta.dirname, '..'); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const until = async (what, fn, sec = 45) => { const end = Date.now() + sec * 1000; for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(400); } };
const free = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); }); const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-gpus-')); const kids = [];
const app = path.join(T, 'app.mjs'); fs.writeFileSync(app, "import http from 'node:http'; http.createServer((q, r) => r.end(JSON.stringify({ card: process.env.CUDA_VISIBLE_DEVICES ?? null, amd: process.env.HIP_VISIBLE_DEVICES ?? null }))).listen(Number(process.argv[2]), '127.0.0.1'); setTimeout(() => process.exit(), 300000);\n");
const tool = (dir, name, js) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), `#!${process.execPath}\n${js}\n`, { mode: 0o755 }); };

async function round(name, dir, services, fn) {
  const port = await free(); const file = path.join(T, `${name}.json`); fs.writeFileSync(file, JSON.stringify({ server: { host: '127.0.0.1', port }, auth: { token: 'stand-in' }, stateDir: path.join(T, `${name}-state`), projects: { roots: [] }, gpu: { enforce: false }, services })); let out = '';
  const k = spawn(process.execPath, ['bin/localdeck.js', 'serve'], { cwd: ROOT, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, LOCALDECK_CONFIG: file, LOCALDECK_NO_SUPERVISOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); k.stdout.on('data', (d) => { out += d; }); k.stderr.on('data', (d) => { out += d; }); kids.push(k);
  const call = async (method, p, body) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { authorization: 'Bearer stand-in', 'x-localdeck': '1', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
  try { const state = await until(`${name}: two cards`, async () => { const s = await call('GET', '/api/state'); return s.gpus?.length === 2 && s.at ? s : null; }); await fn({ state, call, get: () => call('GET', '/api/state') }); console.log(`✔ ${name}`); } catch (e) { console.log(out.slice(-2500)); throw e; } finally { k.kill(); }
}

try {
  const [A, B, C] = [await free(), await free(), await free()]; const holder = spawn(process.execPath, [app, String(A)], { stdio: 'ignore' }); kids.push(holder); const other = spawn(process.execPath, [app, String(B)], { stdio: 'ignore' }); kids.push(other);
  const nv = path.join(T, 'nv'); const U = ['GPU-11111111-aaaa-bbbb-cccc-000000000000', 'GPU-22222222-aaaa-bbbb-cccc-000000000000'];
  tool(nv, 'nvidia-smi', `const a = process.argv.slice(2).join(' '); const say = (l) => console.log(l.join('\\n'));
if (/loop-ms/.test(a)) { say(['0, 91', '1, 4']); setInterval(() => say(['0, 91', '1, 4']), 1000); } else if (/query-compute-apps/.test(a)) say(['${holder.pid}, ${process.execPath}, 18000, ${U[0]}', '${other.pid}, ${process.execPath}, 500, ${U[0]}', '${other.pid}, ${process.execPath}, 2500, ${U[1]}']);
else say(['NVIDIA GeForce RTX 3090, 24576, 18700, 91, 71, 320.10, 350.00, 0, ${U[0]}', 'NVIDIA RTX A4000, 16376, 2600, 4, 38, 21.00, [N/A], 1, ${U[1]}']);`);
  const svc = (id, port, more) => ({ id, name: id, ports: [port], startup: { type: 'command', argv: [process.execPath, app, String(port)] }, gpu: { priority: 50, peakMB: 1000 }, ...more });
  await round('two NVIDIA cards', nv, [svc('big', A), svc('both', B), svc('fresh', C, { gpu: { priority: 50, peakMB: 9000, device: 'auto' } })], async ({ state, call, get }) => {
    assert.deepEqual(state.gpus.map((g) => [g.index, g.name, g.totalMB, g.usedMB, g.tempC]), [[0, 'NVIDIA GeForce RTX 3090', 24576, 18700, 71], [1, 'NVIDIA RTX A4000', 16376, 2600, 38]]); const s = await until('who holds what', async () => { const x = await get(); return x.statuses.big?.vramMB ? x : null; }); assert.equal(s.statuses.big.vramMB, 18000); assert.equal(s.statuses.both.vramMB, 3000, 'one program on two cards is added up'); console.log(`  big ${JSON.stringify(s.statuses.big.vramByGpu)}, both ${JSON.stringify(s.statuses.both.vramByGpu)}`);
    const l = await call('POST', '/api/gpu/lease', { client: 'job', mb: 9000, gpu: 'auto' }); assert.equal(l.decision, 'grant', JSON.stringify(l)); assert.equal(l.gpu ?? l.lease?.gpu, 1, JSON.stringify(l)); await call('DELETE', `/api/gpu/lease/${l.lease?.id || l.id}`); const no = await call('POST', '/api/gpu/lease', { client: 'job', mb: 9000, gpu: 0 }); assert.notEqual(no.decision, 'grant', JSON.stringify(no));
    await call('POST', '/api/services/fresh/start', {}); const env = await until('the program started on the emptier card', async () => (await fetch(`http://127.0.0.1:${C}/`)).json()); assert.deepEqual(env, { card: '1', amd: '1' }); await until('it is up', async () => (await get()).statuses.fresh.up); await call('POST', '/api/services/fresh/stop', {}); await until('it is gone', async () => !(await fetch(`http://127.0.0.1:${C}/`).then(() => true, () => false)));
  });
  const amd = path.join(T, 'amd'); const card = (name, total, used, use, temp, w) => ({ 'Card Series': name, 'VRAM Total Memory (B)': String(total * 1048576), 'VRAM Total Used Memory (B)': String(used * 1048576), 'GPU use (%)': String(use), 'Temperature (Sensor edge) (C)': String(temp), 'Average Graphics Package Power (W)': String(w) });
  tool(amd, 'rocm-smi', `console.log(${JSON.stringify(JSON.stringify({ card0: card('Radeon RX 7900 XTX', 24560, 20100, 88, 64.0, 301.0), card1: card('Radeon RX 7800 XT', 16368, 900, 2, 41.0, 18.0) }))});`);
  await round('two AMD cards', amd, [svc('app', A)], async ({ state, call }) => { assert.deepEqual(state.gpus.map((g) => [g.index, g.vendor, g.name, g.totalMB, g.usedMB, g.utilPct, g.tempC]), [[0, 'amd', 'Radeon RX 7900 XTX', 24560, 20100, 88, 64], [1, 'amd', 'Radeon RX 7800 XT', 16368, 900, 2, 41]]); const l = await call('POST', '/api/gpu/lease', { client: 'job', mb: 8000, gpu: 'auto' }); assert.equal(l.decision, 'grant', JSON.stringify(l)); assert.equal(l.gpu ?? l.lease?.gpu, 1, JSON.stringify(l)); });
  console.log('\nseveral cards: all good');
} finally { for (const k of kids) k.kill('SIGKILL'); await wait(300); fs.rmSync(T, { recursive: true, force: true }); }
process.exit(0);
