// End-to-end check: starts a real LocalDeck from an empty folder and has it
// manage two throwaway programs, from first-run setup to modes, an
// out-of-memory error in a log, plugins and restoring a backup.
//   npm run e2e
// It uses its own config, state and ports, and only advises on the GPU, so it
// never touches anything else on the machine.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-e2e-'));
const file = path.join(dir, 'config.json');
// Not one the system hands out by itself: on Linux an outgoing connection may take that while a program is being restarted.
const free = async (p = 20000 + Math.floor(Math.random() * 9000)) => { for (;; p++) if (await new Promise((r) => { const s = net.createServer().once('error', () => r(false)).listen(p, '127.0.0.1', () => s.close(() => r(true))); })) return p; };
const PORT = await free(); const P1 = await free(PORT + 1); const P2 = await free(P1 + 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, sec = 60) => { const end = Date.now() + sec * 1000; for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(400); } };
const step = (name) => console.log(`✔ ${name}`);

// a program that listens on a port, optionally after a while, and keeps a log
const app = path.join(dir, 'app.mjs');
fs.writeFileSync(app, `import http from 'node:http'; import fs from 'node:fs';
const [port, wait, log] = process.argv.slice(2); fs.appendFileSync(log, 'cuda=' + (process.env.CUDA_VISIBLE_DEVICES ?? '-') + ' at ' + Date.now() + '\\n');
setTimeout(() => http.createServer((q, r) => r.end('{"ok":true}')).listen(Number(port), '127.0.0.1', () => fs.appendFileSync(log, 'up ' + Date.now() + '\\n')), Number(wait));
setTimeout(() => process.exit(), 10 * 60000); // never outlive the test for long
`);
const log1 = path.join(dir, 'base.log'); const log2 = path.join(dir, 'app.log');
fs.writeFileSync(log1, ''); fs.writeFileSync(log2, '');

let child; let out = '';
function boot() {
  child = spawn(process.execPath, ['bin/localdeck.js', 'serve'], { cwd: ROOT, env: { ...process.env, LOCALDECK_CONFIG: file, LOCALDECK_PORT: String(PORT), LOCALDECK_TOKEN: '', LOCALDECK_STATE_DIR: path.join(dir, 'state') }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  return until('LocalDeck answers', async () => (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok);
}
const halt = () => new Promise((r) => { child.once('exit', r); child.kill(); });
let token;
async function call(method, p, body, want = 200) {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method, headers: { authorization: `Bearer ${token}`, 'x-localdeck': '1', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; }
  if (want) assert.equal(r.status, want, `${method} ${p}: ${text.slice(0, 300)}`);
  return j;
}
const get = (p) => call('GET', p);
const isUp = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; } };

try {
  await boot(); token = JSON.parse(fs.readFileSync(file, 'utf8')).auth.token; assert.ok(token.length > 20);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/state`)).status, 401);
  for (const f of ['/', '/app.js', '/features.js', '/order.js', '/i18n.js', '/signin.js', '/pages.js', '/projects.js', '/board.js', '/inside.js', '/covers.js', '/move.js', '/covers.css', '/library.js', '/icons.js', '/story.js', '/look.js', '/look-panel.js', '/qr.js', '/style.css', '/wallpaper.svg', '/doing.js', '/icon.svg', '/icon-glass.svg', '/icon-192.png', '/manifest.webmanifest']) assert.equal((await fetch(`http://127.0.0.1:${PORT}${f}`)).status, 200, f);
  step('first run writes a config, asks for a login and serves the pages');

  const pair = await call('POST', '/api/pair', {}); const claim = () => fetch(`http://127.0.0.1:${PORT}/api/pair/claim`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-localdeck': '1' }, body: JSON.stringify({ code: pair.code.toLowerCase() }) });
  const joined = await claim(); assert.equal(joined.status, 200); assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/state`, { headers: { cookie: joined.headers.get('set-cookie').split(';')[0] } })).status, 200); assert.equal((await claim()).status, 401);
  step('a pairing code signs in one other device, once');

  await call('POST', '/api/gpu/settings', { enforce: false });
  await until('first look at the machine', async () => (await get('/api/setup')).ready);
  assert.equal((await get('/api/setup')).needed, true);
  const code = path.join(dir, 'code'); fs.mkdirSync(path.join(code, 'thing'), { recursive: true }); fs.writeFileSync(path.join(code, 'thing', 'go.mod'), 'module thing');
  const cmd = (port, wait, log) => ({ type: 'command', argv: [process.execPath, app, String(port), String(wait), log], cwd: dir });
  await call('POST', '/api/setup', { roots: [{ path: code }], services: [
    { id: 'base', name: 'Base', ports: [P1], startup: cmd(P1, 1500, log1), health: { url: `http://127.0.0.1:${P1}/` } },
    { id: 'app', name: 'App', ports: [P2], startup: cmd(P2, 0, log2), health: { url: `http://127.0.0.1:${P2}/` }, log: log2, gpu: { priority: 50, peakMB: 1000, preempt: 'none' } }] });
  assert.equal((await get('/api/setup')).needed, false);
  await until('the project is found', async () => (await get('/api/projects')).some((p) => p.name === 'thing' && p.stack.includes('go')));
  step('setup saves folders and services, and the project shows up');

  await call('POST', '/api/gpu/plan', { id: 'app', priority: 70 }); assert.equal((await get('/api/services/app')).gpu.priority, 70);
  assert.deepEqual((await call('POST', '/api/gpu/plan', { order: ['app'] })).changed, []); await call('POST', '/api/gpu/plan', { order: ['base', 'app'] }, 400); await call('POST', '/api/gpu/plan', { id: 'app', priority: 'x' }, 400);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).services.find((x) => x.id === 'app').gpu.priority, 70);
  step('the order on the graphics card is saved to the config');

  const svc = await get('/api/services/app'); await call('PUT', '/api/services/app', { ...svc, dependsOn: ['base'] });
  await call('POST', '/api/services/app/start', {});
  await until('both programs are up', async () => await isUp(P1) && await isUp(P2));
  const at = (f, w) => Number(fs.readFileSync(f, 'utf8').match(new RegExp(`${w} (?:at )?(\\d+)`))?.[1]);
  assert.ok(Number(fs.readFileSync(log2, 'utf8').match(/at (\d+)/)[1]) >= at(log1, 'up'), 'App waited until Base answered');
  await until('the dashboard sees them healthy', async () => { const s = (await get('/api/state')).statuses; return s.base.up && s.app.up && s.app.health?.ok; });
  step('starting App starts Base first and waits for it');

  assert.match((await call('POST', '/api/services/base/stop', {}, 409)).message, /App needs Base/); assert.ok(await isUp(P1));
  step('stopping something others need asks first');

  fs.appendFileSync(log2, 'torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 3.00 GiB\n');
  const oom = await until('the error is noticed', async () => (await get('/api/gpu/oom'))[0]);
  assert.equal(oom.service, 'app'); assert.equal(oom.triedMB, 3072);
  if (oom.totalMB) {
    assert.ok(oom.advice.some((a) => a.code === 'peak-too-low'));
    await call('POST', `/api/gpu/oom/${encodeURIComponent(oom.id)}/apply`, {}); assert.ok((await get('/api/services/app')).gpu.peakMB > 3000);
  }
  assert.ok((await get('/api/state')).alerts.some((a) => a.key === 'oom-app'));
  step(`an out-of-memory error in a log is recorded and explained${oom.totalMB ? ', and the fix applies' : ' (no GPU here)'}`);

  await call('PUT', '/api/modes', { modes: [{ id: 'quiet', name: 'Quiet', stop: ['app', 'base'] }, { id: 'work', name: 'Work', start: ['app'] }] });
  await call('POST', '/api/modes/quiet/start', {}, 202);
  await until('Quiet is done', async () => (await get('/api/modes')).active?.running === false); let m = (await get('/api/modes')).active;
  assert.deepEqual(m.steps.map((s) => `${s.op} ${s.id} ${s.status}`), ['stop app done', 'stop base done']); assert.ok(!await isUp(P1) && !await isUp(P2));
  await sleep(9000); assert.equal((await get('/api/state')).alerts.filter((a) => a.key.startsWith('down-')).length, 0, 'stopped on purpose is not an outage');
  await call('POST', '/api/modes/end', { restore: true }); await until('everything is back', async () => await isUp(P1) && await isUp(P2));
  step('a mode stops in order, raises no alarm, and ending it brings everything back');

  const pd = (await get('/api/plugins')).dir; assert.ok(pd.startsWith(dir)); fs.mkdirSync(pd, { recursive: true });
  fs.writeFileSync(path.join(pd, 'p.mjs'), 'export default { name: "always", alerts: () => [{ key: "x", title: "from a plugin" }] };'); fs.writeFileSync(path.join(pd, 'broken.mjs'), 'export default {');
  const pl = (await call('POST', '/api/plugins', {})).items; assert.equal(pl.find((x) => x.file === 'p.mjs').ok, true); assert.ok(pl.find((x) => x.file === 'broken.mjs').error);
  await until('the plugin alert appears', async () => (await get('/api/state')).alerts.some((a) => a.title === 'from a plugin'));
  step('plugins load, and a broken one is only reported');

  await call('DELETE', '/api/services/app'); assert.equal((await get('/api/config')).services.length, 1);
  const b = (await get('/api/backups'))[0]; const diff = (await get(`/api/backups/${b.id}`)).changes.map((c) => `${c.path} ${c.change}`); assert.ok(diff.includes('services/app added'), diff.join());
  await call('POST', `/api/backups/${b.id}/restore`, {}); assert.ok((await get('/api/config')).services.some((s) => s.id === 'app'));
  assert.ok(!JSON.stringify(await get('/api/backups/export')).includes(token));
  step('a deleted service comes back from a backup; exports carry no token');

  // the Computer page on the real machine: everything read-only, plus one backup between two test folders
  const pc = await until('computer facts', async () => { const o = await get('/api/computer'); return o.mem && o.apps.length ? o : null; }); assert.ok(pc.mem.totalMB > 500);
  for (const x of ['apps', 'startup', 'network', 'backup', 'power', 'automation', 'cleanup', 'jobs', 'disk']) await get(`/api/computer/${x}`);
  await call('POST', '/api/computer/run', { kind: 'trash', paths: [code] }, 409); assert.equal((await call('POST', '/api/computer/prepare', { kind: 'trash', paths: [dir] }, 409)).blocked.length, 1, 'its own folder is protected'); assert.ok(fs.existsSync(code));
  await call('PUT', '/api/computer/settings', { backups: [{ id: 'c', name: 'c', from: code, to: path.join(dir, 'copy') }] }); const plan = await call('POST', '/api/computer/prepare', { kind: 'copy', id: 'c' }); assert.equal(plan.preview.files, 1); assert.ok(!fs.existsSync(path.join(dir, 'copy'))); await call('POST', '/api/computer/run', { id: plan.id }, 202);
  await until('the backup is done', async () => fs.existsSync(path.join(dir, 'copy', 'thing', 'go.mod'))); await call('POST', '/api/computer/run', { id: plan.id }, 409); step('the Computer page reads the machine, refuses to act without a plan, and backs up a folder');

  // only meaningful with a GPU, but must answer either way
  const models = await get('/api/models'); assert.ok(Array.isArray(models.items)); await get('/api/gpu/report?days=1'); assert.match(await get('/metrics'), /localdeck_up 1/);
  await halt(); await boot(); await until('state after a restart', async () => (await get('/api/state')).at);
  assert.equal((await get('/api/gpu/oom')).length, 1); assert.ok((await get('/api/config')).services.length === 2); assert.ok((await until('programs still seen', async () => { const s = (await get('/api/state')).statuses; return s.base.up && s.app.up; })));
  step('a restart keeps settings, records and the running programs');

  await call('POST', '/api/services/app/stop', { force: true }); await call('POST', '/api/services/base/stop', { force: true });
  await until('programs stopped', async () => !await isUp(P1) && !await isUp(P2));
  assert.ok(!/tick failed|TypeError|ReferenceError|Unhandled/.test(out), out.slice(-2000));
  step('both programs stop, and the log has no internal errors');
  console.log('\nend-to-end: all good');
} catch (e) {
  console.error(`\n✖ ${e.stack || e}\n--- LocalDeck output ---\n${out.slice(-3000)}`); process.exitCode = 1;
} finally {
  try { for (const id of ['app', 'base']) await call('POST', `/api/services/${id}/stop`, { force: true }, null); } catch { /* already gone */ }
  child?.kill(); await sleep(500);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* a handle is still open */ }
  process.exit();
}
