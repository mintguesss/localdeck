// Runs what reads and changes a real Linux or macOS machine on things it
// creates itself: programs, ports, connections, disks, network counters,
// systemd and launchd, the trash, ending a program, keep-awake.
// Meant for CI's throwaway machines, so it refuses to run anywhere else.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (process.platform === 'win32' || process.env.GITHUB_ACTIONS !== 'true') { console.log('skipped: only runs on a GitHub Linux or macOS runner'); process.exit(0); }
const mac = process.platform === 'darwin'; const uid = process.getuid(); if (!mac) process.env.XDG_RUNTIME_DIR ||= `/run/user/${uid}`;
const { PosixSnapshot, snapshot } = await import('../src/platform/posix.js'); const { readGpus } = await import('../src/collectors/gpu.js'); const { realSys } = await import('../src/computer/sys.js'); const { Computer } = await import('../src/computer/index.js'); const { Hub } = await import('../src/hub.js'); const { loadConfig } = await import('../src/config.js');
const { autostartState, setAutostart, startService, stopService } = await import('../src/services.js'); const { answers } = await import('../src/collectors/health.js'); const { NetRate } = await import('../src/computer/vitals.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const until = async (what, fn, sec = 20) => { const end = Date.now() + sec * 1000; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(300); } };
// every check runs, so that one round on the machine shows all that is wrong
let bad = 0; const check = async (name, fn) => { try { const more = await fn(); console.log(`✔ ${name}${more ? ` (${more})` : ''}`); } catch (e) { bad++; console.log(`✖ ${name}\n   ${String(e.stack || e).split('\n').slice(0, 6).join('\n   ')}`); } };

const T = fs.mkdtempSync(path.join(os.homedir(), 'ld os test ')); const PORT = 47391; const app = path.join(T, 'app.mjs'); const node = process.execPath;
fs.writeFileSync(app, `import net from 'node:net'; const [mode, port] = process.argv.slice(2); if (mode === 'serve') net.createServer((s) => s.on('error', () => {})).listen(Number(port), '127.0.0.1'); else net.connect(Number(port), '127.0.0.1').on('error', () => process.exit(1)); setTimeout(() => process.exit(), 300000);\n`);
// a program with spaces in its path and a long name, like most Mac apps
const own = path.join(T, 'Long Named Program'); fs.copyFileSync(node, own); fs.chmodSync(own, 0o755); const kids = []; const start = (f, ...a) => { const k = spawn(f, a, { stdio: 'ignore' }); kids.push(k); return k; };
const server = start(own, app, 'serve', String(PORT)); await until('the test server', () => answers(PORT)); const client = start(node, app, 'talk', String(PORT)); await wait(800);

await check('programs: name, command, parent and memory', async () => {
  const s = await snapshot(); assert.equal(s.ok, true, s.error); assert.ok(s.processes.length > 20); const p = s.processes.find((x) => x.pid === server.pid); assert.ok(p, 'the test server is in the list'); assert.equal(p.ppid, process.pid); assert.ok(p.cmd.includes(app), p.cmd); assert.ok(p.wsMB > 10 && p.wsMB < 2000, `${p.wsMB} MB`);
  if (mac) { assert.equal(p.name, 'Long Named Program'); assert.equal(p.exe, own); } else assert.ok(['Long Named Program', 'Long Named Prog'].includes(p.name), p.name); return `${s.processes.length} programs, this one is "${p.name}"`;
});
await check('ports: who listens, and who talks to whom', async () => {
  const w = new PosixSnapshot(); const a = await w.snapshot(); assert.ok(a.listen.some((l) => l.port === PORT && l.pid === server.pid), JSON.stringify(a.listen.filter((l) => l.port === PORT))); const b = await w.snapshot(); assert.ok(b.talks.some((x) => x.port === PORT && x.pid === client.pid), JSON.stringify(b.talks.slice(0, 5))); assert.equal(await answers(PORT), true); assert.equal(await answers(PORT + 1), false); return `${a.listen.length} ports, ${b.talks.length} connections`;
});
await check('disks', async () => { const { disks } = await snapshot(); const d = disks.find((x) => x.name === '/'); assert.ok(d && d.freeGB > 1 && d.usedGB > 1, JSON.stringify(disks)); return disks.map((x) => `${x.name} ${x.freeGB} GB free`).join(', '); });
await check('network: the bytes that went through', async () => {
  const r = new NetRate(); const a = await snapshot(); assert.ok(a.net.length >= 1, 'a card that leads out'); r.add(a.net, 0); for (let i = 0; i < 3; i++) await (await fetch('https://github.com/')).text(); const b = await snapshot(); const d = r.add(b.net, 5000); assert.ok(d.down > 100000 && d.up > 500, JSON.stringify([a.net, b.net])); return `${a.net.map((x) => x.id)}: ${Math.round(d.down / 1024)} KB in, ${Math.round(d.up / 1024)} KB out`;
});
await check('processor temperature and graphics: a number, or an honest nothing', async () => { const { cpuC } = await snapshot(); assert.ok(cpuC == null || (cpuC > 0 && cpuC < 120), String(cpuC)); const g = await readGpus(); if (g.ok) for (const x of g.gpus) assert.ok(x.name && (x.usedMB == null || x.usedMB >= 0) && (x.utilPct == null || (x.utilPct >= 0 && x.utilPct <= 100)), JSON.stringify(x)); else assert.ok(g.error); return `cpu ${cpuC ?? '–'}, ${g.ok ? JSON.stringify(g.gpus) : g.error}`; });
await check('starting and stopping a program', async () => {
  const s = { id: 'x', ports: [PORT + 2], startup: { type: 'command', argv: [node, app, 'serve', String(PORT + 2)] } }; assert.equal((await startService(s)).ok, true); await until('it answers', () => answers(PORT + 2)); const r = await stopService(s, await snapshot()); assert.equal(r.ok, true, r.message); await until('it is gone', async () => !await answers(PORT + 2));
});

if (!mac) await check('a systemd user service: state, start, stop, start with the computer', async () => {
  try { execFileSync('sudo', ['loginctl', 'enable-linger', os.userInfo().username], { stdio: 'ignore' }); } catch { /* it may be on already */ } await until('the user\'s systemd', () => fs.existsSync(`/run/user/${uid}/bus`));
  const unit = 'ld-os-test.service'; const f = path.join(os.homedir(), '.config', 'systemd', 'user', unit); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `[Service]\nExecStart="${node}" "${app}" serve ${PORT + 3}\n[Install]\nWantedBy=default.target\n`); execFileSync('systemctl', ['--user', 'daemon-reload']);
  const s = { id: 'u', ports: [PORT + 3], startup: { type: 'systemd-user', unit } }; const look = async () => autostartState(s, await snapshot({ units: [unit] })); try {
    assert.deepEqual([(await look()).exists, (await look()).enabled], [true, false]); let r = await startService(s); assert.equal(r.ok, true, r.message); await until('it answers', () => answers(PORT + 3)); assert.equal((await look()).state, 'Running'); r = await setAutostart(s, true); assert.equal(r.ok, true, r.message); assert.equal((await look()).enabled, true); r = await setAutostart(s, false); assert.equal((await look()).enabled, false); r = await stopService(s, {}); assert.equal(r.ok, true, r.message); await until('it is gone', async () => !await answers(PORT + 3)); assert.notEqual((await look()).state, 'Running');
    assert.equal(autostartState({ startup: { type: 'systemd-user', unit: 'ld-none.service' } }, await snapshot({ units: ['ld-none.service'] })).exists, false);
  } finally { try { execFileSync('systemctl', ['--user', 'disable', '--now', unit], { stdio: 'ignore' }); } catch { /* never started */ } fs.rmSync(f, { force: true }); }
});
if (mac) await check('a launchd agent: state, start, stop, start with the computer', async () => {
  const label = 'test.localdeck.os'; const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', `${label}.plist`); fs.mkdirSync(path.dirname(plist), { recursive: true }); fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>${label}</string><key>ProgramArguments</key><array>${[node, app, 'serve', String(PORT + 3)].map((x) => `<string>${x}</string>`).join('')}</array></dict></plist>\n`);
  const s = { id: 'l', ports: [PORT + 3], startup: { type: 'launchd', label, plist } }; const look = async () => autostartState(s, await snapshot({ labels: [label] })); try {
    assert.equal((await look()).enabled, false); let r = await setAutostart(s, true); assert.equal(r.ok, true, r.message); assert.equal((await look()).enabled, true); r = await startService(s); assert.equal(r.ok, true, r.message); await until('it answers', () => answers(PORT + 3)); assert.equal((await look()).state, 'Running'); r = await stopService(s, {}); assert.equal(r.ok, true, r.message); await until('it is gone', async () => !await answers(PORT + 3)); assert.ok((await realSys.startup()).some((e) => e.name === label)); r = await setAutostart(s, false); assert.equal(r.ok, true, r.message); assert.equal((await look()).enabled, false);
  } finally { try { execFileSync('launchctl', ['unload', '-w', plist], { stdio: 'ignore' }); } catch { /* not loaded */ } fs.rmSync(plist, { force: true }); }
});

const cfg = path.join(T, 'cfg'); fs.mkdirSync(path.join(cfg, 'state'), { recursive: true }); fs.writeFileSync(path.join(cfg, 'c.json'), JSON.stringify({ auth: { token: 'x' }, stateDir: path.join(cfg, 'state') })); const hub = new Hub(loadConfig(path.join(cfg, 'c.json'), {}), { logger: console }); const c = new Computer(hub, { sys: realSys }); hub.computer = c; const last = async () => { for (const j of c.jobs) await j.done; return c.jobs[0]; };
await check('health, a sample of the load, battery, a scan of a folder', async () => {
  const h = await realSys.health(); assert.ok(h.uptimeDays >= 0, JSON.stringify(h).slice(0, 300)); const s = await realSys.sample(); assert.ok(s.memTotalMB > 1000 && s.procs.length >= 1, JSON.stringify(s).slice(0, 300)); assert.ok([true, false].includes(await realSys.battery())); fs.mkdirSync(path.join(T, 'scan', 'deep'), { recursive: true }); fs.writeFileSync(path.join(T, 'scan', 'deep', 'big.bin'), Buffer.alloc(3e6, 1)); const x = await realSys.scan(path.join(T, 'scan')); assert.ok(x.total >= 3e6 && x.total < 4e6, String(x.total)); return `${Math.round(s.memTotalMB / 1024)} GB of memory`;
});
await check('the trash: gone from its place, or left alone and said so', async () => {
  const f = path.join(T, '測試 file.txt'); fs.writeFileSync(f, 'x'); const p = await c.prepare('trash', { paths: [f, '/etc/hosts'] }); assert.equal(p.preview.blocked.length, 1, JSON.stringify(p.preview.blocked)); await c.run(p.id); const j = await last(); if (j.status === 'done') { assert.ok(!fs.existsSync(f)); return 'moved'; } assert.ok(fs.existsSync(f), 'a failure must not lose the file'); assert.ok(!mac, j.result.message); return `no trash here: ${j.result.message}`;
});
await check('ending a program', async () => {
  const k = start(own, app, 'serve', String(PORT + 4)); await until('it answers', () => answers(PORT + 4)); const s = await snapshot(); hub.snap = { ...s, listen: [], processes: s.processes.filter((x) => x.pid !== server.pid).map((x) => (x.pid === k.pid ? { ...x, ppid: 1, name: 'ldsleeper' } : x)) }; c.setMem({ totalMB: 1000, freeMB: 500 }); c.observe({ statuses: {}, disks: [], gpu: null, now: new Date() });
  const p = await c.prepare('end', { key: 'ldsleeper', force: true }); assert.ok(p.id, JSON.stringify(p)); await c.run(p.id, { ack: true }); const j = await last(); assert.equal(j.status, 'done', j.result?.message); await until('it is gone', async () => !await answers(PORT + 4));
});
await check('keep-awake starts and ends, or says why it can not', async () => { const n = async () => (await snapshot()).processes.filter((x) => x.ppid === process.pid && /caffeinate|systemd-inhibit/.test(x.cmd)).length; c.setAwake(true); await wait(1500); if (!mac && c.powerInfo().awakeNo != null) { assert.equal(c.powerInfo().awake, false); return `not allowed here: ${c.powerInfo().awakeNo}`; } assert.equal(await n(), 1); assert.equal(c.powerInfo().awake, true); c.setAwake(false); await until('it ends', async () => await n() === 0); });
await check('updates: a list, or a reason', async () => { const u = await realSys.updates(); assert.ok(u && typeof u.ok === 'boolean', JSON.stringify(u)); if (u.ok) assert.ok(Array.isArray(u.items) && u.items.every((x) => x.id && x.name), JSON.stringify(u.items.slice(0, 2))); return u.ok ? `${u.items.length} waiting` : JSON.stringify(u).slice(0, 120); });

for (const k of kids) k.kill('SIGKILL'); c.stop(); fs.rmSync(T, { recursive: true, force: true }); console.log(bad ? `\n${bad} wrong` : `\nreal ${mac ? 'macOS' : 'Linux'}: all good`); process.exit(bad ? 1 : 0);
