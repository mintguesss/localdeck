// Runs the parts that really change a Windows machine (recycle bin, ending a
// process, the startup switch, keep-awake) on things it creates itself.
// Meant for CI's throwaway machines, so it refuses to run anywhere else.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') { console.log('skipped: only runs on a GitHub Windows runner'); process.exit(0); }
const { realSys } = await import('../src/computer/sys.js'); const { Computer } = await import('../src/computer/index.js'); const { Hub } = await import('../src/hub.js'); const { loadConfig } = await import('../src/config.js'); const { snapshot } = await import('../src/platform/windows.js');
const step = (n) => console.log(`✔ ${n}`); const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const T = path.join('C:\\', `ld-os-test-${Date.now()}`); const cfg = path.join(T, 'cfg'); fs.mkdirSync(path.join(cfg, 'state'), { recursive: true }); fs.writeFileSync(path.join(cfg, 'c.json'), JSON.stringify({ auth: { token: 'x' }, stateDir: path.join(cfg, 'state') }));
const hub = new Hub(loadConfig(path.join(cfg, 'c.json'), {}), { logger: console }); const c = new Computer(hub, { sys: realSys }); hub.computer = c;
const last = async () => { for (const j of c.jobs) await j.done; return c.jobs[0]; };
const D = path.join(T, 'data'); const f = path.join(D, '測試 檔案.bin'); fs.mkdirSync(path.join(D, 'dir', 'deep'), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(300000, 7)); fs.writeFileSync(path.join(D, 'dir', 'deep', 'a.txt'), 'x'); const held = path.join(D, 'held.txt'); fs.writeFileSync(held, 'x');

const bin = async () => (await realSys.binInfo()).find((b) => b.drive === 'C'); const before = await bin();
let p = await c.prepare('trash', { paths: [f, path.join(D, 'dir'), 'C:\\Windows\\notepad.exe'] }); assert.deepEqual(p.preview.blocked.map((b) => b.code), ['windows']); await c.run(p.id); let j = await last();
assert.equal(j.status, 'done', j.result.message); assert.ok(!fs.existsSync(f) && !fs.existsSync(path.join(D, 'dir'))); assert.equal((await bin()).items, before.items + 2); step('files go to the recycle bin, and Windows files are refused');

const lock = spawn('powershell.exe', ['-NoProfile', '-Command', `$h=[IO.File]::Open('${held}','Open','Read','None'); 'ok'; Start-Sleep 60`], { stdio: ['ignore', 'pipe', 'ignore'] }); await new Promise((r) => lock.stdout.once('data', r));
p = await c.prepare('trash', { paths: [held] }); await c.run(p.id); j = await last(); assert.equal(j.status, 'failed'); assert.ok(fs.existsSync(held)); lock.kill(); await wait(800); step('a file in use stays and is reported');
p = await c.prepare('trash', { paths: [held], forever: true }); assert.equal((await c.run(p.id)).code, 'needs-ack'); assert.ok(fs.existsSync(held)); await c.run(p.id, { ack: true }); j = await last(); assert.equal(j.status, 'done'); assert.ok(!fs.existsSync(held)); step('deleting forever needs the acknowledgement');
p = await c.prepare('bin', { drive: 'C' }); assert.equal(p.needsAck, true); await c.run(p.id, { ack: true }); j = await last(); assert.equal(j.status, 'done', j.result.message); assert.equal((await bin()).items, 0); step('the recycle bin empties');

const exe = path.join(T, 'ldsleeper.exe'); fs.copyFileSync(process.execPath, exe); const kid = spawn(exe, ['-e', 'setTimeout(()=>{},600000)'], { detached: true, stdio: 'ignore' }); await wait(1500);
const s = await snapshot({}); hub.snap = { ...s, listen: [], processes: s.processes.map((x) => (x.pid === kid.pid ? { ...x, ppid: 1 } : x)) }; c.setMem({ totalMB: 1000, freeMB: 500 }); c.observe({ statuses: {}, disks: [], gpu: null, now: new Date() });
assert.equal((await c.prepare('end', { key: 'windows' })).error, 'blocked'); assert.equal((await c.prepare('trash', { paths: [exe] })).blocked[0].code, 'in-use'); p = await c.prepare('end', { key: 'ldsleeper', force: true }); await c.run(p.id, { ack: true }); j = await last(); assert.equal(j.status, 'done', j.result.message); assert.ok(!realSys.alive(kid.pid)); step('a program can be ended; Windows can not');

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; execFileSync('reg', ['add', RUN, '/v', 'LD-Test', '/d', 'cmd /c rem', '/f']); const entry = async () => (await c.startupList()).items.find((e) => e.name === 'LD-Test');
assert.equal((await entry()).enabled, true); for (const on of [false, true, false]) { p = await c.prepare('startup', { id: (await entry()).id, on }); assert.equal((await c.run(p.id)).ok, true); assert.equal((await entry()).enabled, on); } assert.match(execFileSync('reg', ['query', RUN, '/v', 'LD-Test'], { encoding: 'utf8' }), /cmd \/c rem/); step('startup entries switch off and on, and are never removed');

// the helper carries a long encoded script; the query that counts it doesn't
const helpers = () => Number(execFileSync('powershell', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object { $_.CommandLine -match 'EncodedCommand [A-Za-z0-9+/=]{40}' }).Count`], { encoding: 'utf8' }).trim());
c.setAwake(true); await wait(2500); assert.equal(helpers(), 1); c.setAwake(false); await wait(1500); assert.equal(helpers(), 0); step('keep-awake starts and stops');
assert.ok((await realSys.health()).uptimeDays >= 0); assert.ok((await realSys.sample()).memTotalMB > 0); const scan = await realSys.scan('C:\\'); assert.ok(scan.total > 1e9 && scan.nodes.length > 10); step(`health, sampling and a scan of C: (${Math.round(scan.total / 1e9)} GB, ${Math.round(scan.ms / 1000)} s)`);
c.stop(); console.log('\nreal Windows actions: all good'); process.exit(0);
