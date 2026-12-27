// The computer pages. Most of these are about what must NOT happen: files that
// can't be deleted, plans that can't be replayed, rules that can't do harm.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ConfirmBook } from '../src/computer/confirm.js';
import { guard, within } from '../src/computer/guard.js';
import { scanNode, folder, biggest, growth, forget, byKind, explain, duplicates, parseScanLine, finish } from '../src/computer/disk.js';
import { survey, remove, sizeOf, targets } from '../src/computer/cleanup.js';
import { assess, diagnose } from '../src/computer/health.js';
import { groupApps, canEnd, nowOf, ownTree, runsOf, scriptOf, startName } from '../src/computer/apps.js';
import { openPorts, track, scopeOf } from '../src/computer/network.js';
import { checkCopy, compare, runCopy, atRisk, OLD } from '../src/computer/copies.js';
import { Automation, checkRule, holds, DO } from '../src/computer/automation.js';
import { parseWinget, parseApt, wakePacket } from '../src/computer/sys.js';
import { Computer } from '../src/computer/index.js';
import { loadConfig, validate, merge, DEFAULTS } from '../src/config.js';
import { Hub } from '../src/hub.js';
import { createServer } from '../src/server/http.js';

const quiet = { warn() {}, error() {}, log() {} };
const made = []; process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* in use */ } });
const tmp = () => { const d = fs.realpathSync.native(fs.mkdtempSync(path.join(process.platform === 'darwin' ? os.homedir() : os.tmpdir(), 'ld-pc-'))); made.push(d); return d; };
const put = (f, bytes = 10, daysOld = 0) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(bytes, 1)); if (daysOld) { const t = new Date(Date.now() - daysOld * 86400000); fs.utimesSync(f, t, t); } return f; };
const ageDir = (d, daysOld) => { const t = new Date(Date.now() - daysOld * 86400000); for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) ageDir(path.join(d, e.name), daysOld); fs.utimesSync(d, t, t); };

// ---------- confirmation ----------
test('plans run once, expire, and irreversible ones need an acknowledgement', () => {
  let t = 1000; const b = new ConfirmBook({ ttlMs: 100, now: () => t });
  const a = b.add('x', { secret: 1 }, { irreversible: true }); assert.equal(a.payload, undefined, 'the page never sees the payload'); assert.equal(a.needsAck, true);
  assert.equal(b.take(a.id).error, 'needs-ack'); assert.equal(b.take(a.id, { ack: 'yes' }).error, 'needs-ack'); assert.equal(b.take(a.id, { ack: true }).payload.secret, 1); assert.equal(b.take(a.id, { ack: true }).error, 'expired');
  const c = b.add('x', {}, {}); t += 101; assert.equal(b.take(c.id).error, 'expired'); assert.equal(b.take('nope').error, 'expired');
});

// ---------- guard ----------
const W = { platform: 'win32', home: 'C:\\Users\\me', env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramData: 'C:\\ProgramData' }, protect: ['D:\\project\\localdeck'] };
test('Windows: nothing that belongs to the system, programs or accounts can be deleted', () => {
  const code = (p, ctx = W) => { const g = guard(p, ctx); return g.ok ? 'ok' : g.code; };
  const no = { 'C:\\': 'drive-root', 'D:\\': 'drive-root', 'D:\\.': 'drive-root', 'C:\\x\\..': 'drive-root', 'C:\\Windows': 'windows', 'c:\\WINDOWS\\System32\\x.dll': 'windows', 'C:\\Users\\me\\..\\..\\Windows\\explorer.exe': 'windows', 'C:/Windows/Temp': 'windows', 'C:\\pagefile.sys': 'windows', 'C:\\hiberfil.sys': 'windows', 'D:\\$Recycle.Bin\\S-1': 'windows', 'D:\\System Volume Information': 'windows',
    'C:\\Program Files': 'installed-app', 'C:\\Program Files\\Git\\bin': 'installed-app', 'C:\\Program Files (x86)\\Steam': 'installed-app', 'C:\\Users\\me\\AppData\\Local\\Programs\\Ollama': 'installed-app', 'C:\\ProgramData\\BlueStacks_nxt': 'app-data-shared',
    'C:\\Users': 'home', 'C:\\Users\\me': 'home', 'C:\\Users\\me\\': 'home', 'C:\\Users\\other\\x': 'other-user', 'C:\\Users\\me\\Documents': 'home-folder', 'C:\\users\\ME\\desktop': 'home-folder', 'C:\\Users\\me\\AppData': 'home-folder', 'C:\\Users\\me\\.ssh\\id_rsa': 'secrets',
    'C:\\Users\\me\\AppData\\Local\\LINE': 'app-data', 'C:\\Users\\me\\AppData\\Roaming\\discord': 'app-data', 'C:\\Users\\me\\.claude': 'app-data', 'C:\\Users\\me\\AppData\\Local\\pip\\cache': 'use-cleanup', 'C:\\Users\\me\\AppData\\Local\\Temp': 'use-cleanup',
    'D:\\SteamLibrary\\steamapps\\common\\Game': 'managed', 'D:\\SteamLibrary\\steamapps\\common\\Game\\x.pak': 'managed', 'D:\\docker\\docker_data.vhdx': 'managed', 'E:\\pip\\cache\\x': 'use-cleanup', 'D:\\project\\localdeck': 'localdeck', 'D:\\project': 'localdeck', 'D:\\project\\localdeck\\.state\\x': 'localdeck', 'relative\\x': 'not-absolute', '': 'not-absolute', '\\\\nas\\share\\x': 'network-path', '\\\\?\\C:\\Windows': 'network-path', '\\Windows': 'network-path', 'C:\\a\0b': 'not-absolute' };
  for (const [p, c] of Object.entries(no)) assert.equal(code(p), c, p);
  for (const p of ['D:\\games\\old', 'C:\\Users\\me\\Downloads\\big.iso', 'C:\\Users\\me\\Desktop\\a.zip', 'C:\\WindowsBackup', 'D:\\project\\localdeck2', 'D:\\project\\other\\node_modules']) assert.equal(code(p), 'ok', p);
});

test('guard: running programs, services and unpushed work', () => {
  const ctx = { ...W, processes: [{ pid: 1, name: 'game.exe', exe: 'D:\\games\\old\\bin\\game.exe' }], services: [{ id: 's', name: 'Web', up: true, project: 'D:\\web' }, { id: 't', name: 'Off', up: false, cwd: 'D:\\off' }], projects: [{ name: 'p1', path: 'D:\\code\\p1', git: { isRepo: true, remote: 'x', ahead: 2 } }, { name: 'p2', path: 'D:\\code\\p2', git: { isRepo: false } }] };
  assert.deepEqual([guard('D:\\games', ctx).code, guard('D:\\games', ctx).by], ['in-use', 'game.exe']); assert.equal(guard('D:\\web', ctx).code, 'in-use'); assert.deepEqual(guard('D:\\web\\models\\big.safetensors', ctx).warnings, [{ code: 'service-running', x: 'Web' }]);
  assert.deepEqual(guard('D:\\code', ctx).warnings.map((w) => w.code), ['project-unpushed', 'project-no-git']); assert.deepEqual(guard('D:\\off', ctx).warnings.map((w) => w.code), ['service-files']);
});

test('Linux and macOS: the same idea', () => {
  const ctx = { platform: 'linux', home: '/home/me', env: {}, protect: ['/home/me/localdeck'] }; const code = (p) => { const g = guard(p, ctx); return g.ok ? 'ok' : g.code; };
  for (const [p, c] of Object.entries({ '/': 'drive-root', '/etc/passwd': 'windows', '/usr': 'windows', '/home': 'home', '/home/me': 'home', '/home/you/x': 'other-user', '/home/me/.ssh': 'secrets', '/home/me/.config/x': 'app-data', '/opt/x': 'installed-app', '/home/me/localdeck/src': 'localdeck', 'x': 'not-absolute' })) assert.equal(code(p), c, p);
  assert.equal(code('/home/me/videos/a.mkv'), 'ok'); assert.equal(code('/mnt/data/old'), 'ok'); assert.equal(within('/a/bc', '/a/b', 'linux'), false);
});

// ---------- disk ----------
const node = (p, b, n = 1) => [p, b, n, 0];
const SCAN = () => ({ root: 'C:\\', total: 1000, nodes: [node('C:\\', 1000), node('C:\\Users', 700), node('C:\\Users\\me', 700), node('C:\\Users\\me\\proj', 300), node('C:\\Users\\me\\proj\\node_modules', 280), node('C:\\Windows', 250)], big: [['C:\\Users\\me\\movie.mkv', 350, 5]], kinds: { '.mkv': [350, 1], '.zzz': [10, 2] } });

test('biggest: names the things themselves, not the folders on the way', () => {
  const b = biggest(SCAN()); assert.deepEqual(b.slice(0, 3).map((x) => [x.name, x.bytes]), [['movie.mkv', 350], ['proj › node_modules', 280], ['Windows', 250]]); assert.equal(b[1].about.how, 'trash'); assert.ok(!b.some((x) => x.name === 'Users' && !x.rest));
  assert.ok(b.reduce((a, x) => a + x.bytes, 0) <= 1000, 'nothing is counted twice');
  const f = folder(SCAN(), 'C:\\Users\\me'); assert.equal(f.children[0].name, 'movie.mkv'); assert.equal(f.restBytes, 50); assert.equal(f.parent, 'C:\\Users'); assert.equal(folder(SCAN(), 'C:\\nope'), null); assert.equal(folder(SCAN()).parent, null);
  assert.deepEqual(byKind(SCAN().kinds).map((k) => k.kind), ['video', 'other']);
});
test('growth points at the folder that grew; forgetting keeps the sums right', () => {
  const now = SCAN(); const old = SCAN(); old.total = 600; old.nodes = old.nodes.map((n) => (/proj|^C:\\$|Users/.test(n[0]) ? node(n[0], Math.max(0, n[1] - 270)) : n)); old.nodes.find((n) => n[0] === 'C:\\')[1] = 730; old.total = 730;
  assert.deepEqual(growth(now, old, { min: 100 }).map((g) => [g.path, g.grew]), [['C:\\Users\\me\\proj\\node_modules', 270]]); assert.deepEqual(growth(now, null), []);
  forget(now, 'c:\\users\\me\\PROJ'); assert.equal(now.total, 700); assert.equal(now.nodes.find((n) => n[0] === 'C:\\Users')[1], 400); assert.equal(now.nodes.length, 4); assert.equal(folder(now, 'C:\\Users\\me').bytes, 400);
  forget(now, 'C:\\Users\\me\\movie.mkv'); assert.equal(now.big.length, 0); assert.equal(now.total, 350); forget(now, 'C:\\nothing'); assert.equal(now.total, 350);
});
test('well-known places are explained', () => {
  const c = (p) => { const e = explain(p); return e ? `${e.code} ${e.how}` : null; };
  assert.equal(c('C:\\hiberfil.sys'), 'hibernate system'); assert.equal(c('D:\\x\\hiberfil.sys'), null); assert.equal(c('C:\\Users\\a\\AppData\\Local\\pip\\cache'), 'pip-cache clean'); assert.equal(c('D:\\SteamLibrary\\steamapps\\common\\Some Game'), 'steam-game app'); assert.equal(c('C:\\Users\\a\\AppData\\Local\\LINE'), 'app-folder app'); assert.equal(c('C:\\Users\\a\\AppData\\Local\\Programs\\X'), 'program uninstall'); assert.equal(c('/home/a/p/.venv'), 'venv trash'); assert.equal(c('D:\\photos of mine'), null);
});
test('duplicates: same content, and archives next to their unpacked folder', async () => {
  const s = { root: 'D:\\', total: 1, nodes: [node('D:\\', 1), node('D:\\notes', 900)], big: [['D:\\notes.zip', 800, 1], ['D:\\a.mkv', 500, 1], ['D:\\b\\a.mkv', 500, 9], ['D:\\c.mkv', 500, 2], ['D:\\Windows\\x', 500, 1]], kinds: {} };
  const d = await duplicates(s, async (p) => (p.endsWith('c.mkv') ? 'other' : 'same')); assert.deepEqual(d.map((x) => [x.code, x.keep, x.extra]), [['unpacked', 'D:\\notes', ['D:\\notes.zip']], ['same', 'D:\\a.mkv', ['D:\\b\\a.mkv']]]);
});
test('scanner: sizes add up, links are not followed, output of the Windows scanner parses', async () => {
  const d = tmp(); put(path.join(d, 'a', 'big.bin'), 50000); put(path.join(d, 'a', 'b', 'x.txt'), 300); put(path.join(d, 'c.txt'), 20);
  const outside = tmp(); put(path.join(outside, 'huge'), 90000); fs.symlinkSync(outside, path.join(d, 'link'), 'junction');
  const s = await scanNode(d, { minDir: 1, minFile: 20000 }); // small files fill a whole disk block on Linux and macOS
  if (process.platform === 'win32') assert.equal(s.total, 50320); assert.ok(s.total < 90000); assert.equal(s.files, 3); assert.deepEqual(s.big.map((b) => path.basename(b[0])), ['big.bin']); assert.ok(s.nodes.some((n) => n[0] === path.join(d, 'a', 'b')));
  await assert.rejects(scanNode(d, { cancelled: () => true }), /cancelled/);
  const acc = { root: 'C:\\', nodes: [], big: [], kinds: {} }; let prog; for (const l of ['P\t5\t100\tC:\\x', 'F\t99\t7\tC:\\x\\y z.bin', 'D\t120\t3\t7\tC:\\x', 'E\t99\t1\t.bin', 'E\t21\t2\t', 'S\t120\t3\t2\t1\t0\t45', 'noise']) parseScanLine(l, acc, (p) => { prog = p; });
  const f = finish(acc); assert.equal(f.total, 120); assert.deepEqual(f.big, [['C:\\x\\y z.bin', 99, 7]]); assert.equal(f.kinds['.bin'][0], 99); assert.equal(prog.files, 5); assert.equal(f.denied, 1);
});
test('the Windows scanner agrees with the portable one', { skip: process.platform !== 'win32' }, async () => {
  const { realSys } = await import('../src/computer/sys.js'); const d = tmp(); put(path.join(d, '資料 夾', 'a.bin'), 70000); put(path.join(d, 'x.log'), 1234); const out = tmp(); put(path.join(out, 'no'), 50000); fs.symlinkSync(out, path.join(d, 'j'), 'junction');
  const a = await realSys.scan(d, { minDir: 1, minFile: 60000 }); const b = await scanNode(d, { minDir: 1, minFile: 60000 }); assert.equal(a.total, b.total); assert.equal(a.files, b.files); assert.deepEqual(a.nodes.map((n) => [n[0], n[1]]).sort(), b.nodes.map((n) => [n[0], n[1]]).sort()); assert.deepEqual(a.big.map((x) => x.slice(0, 2)), b.big.map((x) => x.slice(0, 2))); assert.ok(Math.abs(a.big[0][2] - b.big[0][2]) <= 1);
});

// ---------- cleanup ----------
test('cleanup: keeps what is new, in use or ours; removes only what was listed', async () => {
  const d = tmp(); put(path.join(d, 'old', 'a'), 100, 9); put(path.join(d, 'old2'), 50, 9); put(path.join(d, 'fresh', 'b'), 100); put(path.join(d, 'used', 'c'), 100, 9); put(path.join(d, 'ours', 'x', 'y'), 100, 9); for (const x of ['old', 'used', 'ours']) ageDir(path.join(d, x), 9);
  const [t] = await survey([{ id: 'temp', dirs: [d, path.join(d, 'missing')], minAgeDays: 3 }], { processes: [{ pid: 1, name: 'app', cmd: `node ${path.join(d, 'used', 'c')}` }], protect: [path.join(d, 'ours', 'x')] });
  assert.deepEqual(t.items.map((i) => path.basename(i.path)).sort(), ['old', 'old2']); assert.equal(t.kept, 3); assert.equal(t.bytes, 150);
  put(path.join(d, 'later'), 10, 9); put(path.join(d, 'old2'), 60); // used again after the plan was made
  const r = await remove(t.items, { minAgeDays: 3 }); assert.equal(r.removed, 1); assert.equal(r.freed, 100); assert.equal(r.skipped[0].why, 'changed'); assert.deepEqual(fs.readdirSync(d).sort(), ['fresh', 'later', 'old2', 'ours', 'used']);
  const busy = await remove([{ path: path.join(d, 'later') }], { rm: async () => { throw Object.assign(new Error('x'), { code: 'EBUSY' }); } }); assert.equal(busy.skipped[0].why, 'in-use'); assert.equal(busy.freed, 0);
  const s = await survey([{ id: 'chrome', dirs: [d], app: ['chrome'] }], { processes: [{ pid: 2, name: 'chrome.exe' }] }); assert.equal(s[0].busy, 'chrome');
});
test('cleanup: a folder in use is known by one glance, progress reaches the end, links are not entered', async () => {
  const d = tmp(); for (let i = 0; i < 300; i++) put(path.join(d, 'busy', `s${i % 6}`, `f${i}`), 1); let got = await sizeOf(path.join(d, 'busy'), { newer: Date.now() - 86400000 }); assert.ok(got.files < 60, `stopped early, not after ${got.files}`); got = await sizeOf(path.join(d, 'busy')); assert.equal(got.files, 300);
  const seen = []; await survey([{ id: 'a', dirs: [d] }, { id: 'b', dirs: [path.join(d, 'busy')] }], { onProgress: (n, of, id) => seen.push([n, of, id]) }); assert.equal(seen.length, 7); assert.deepEqual(seen.at(-1), [7, 7, 'b']); assert.deepEqual(seen.map((x) => x[0]), [1, 2, 3, 4, 5, 6, 7]);
  const mine = put(path.join(d, 'mine', 'letter'), 9); fs.mkdirSync(path.join(d, 'c')); fs.symlinkSync(path.join(d, 'mine'), path.join(d, 'c', 'l'), 'junction'); put(path.join(d, 'c', 'x', 'y'), 40); let n = 0; const r = await remove([{ path: path.join(d, 'c') }], { onFile: () => n++ }); assert.equal(r.removed, 1); assert.ok(!fs.existsSync(path.join(d, 'c'))); assert.ok(fs.existsSync(mine), 'what a link points to stays'); assert.ok(r.freed >= 40); assert.equal(n, 2);
  let k = 0; const h = await remove([{ path: path.join(d, 'busy') }, { path: path.join(d, 'mine') }], { onFile: () => k++, stop: () => k >= 20 }); assert.ok(k >= 20 && k < 60, String(k)); assert.equal(h.removed, 0); assert.ok(fs.existsSync(mine), 'stopped means stopped');
});
test('cleanup targets stay inside cache folders', () => {
  for (const t of targets({ env: { LOCALAPPDATA: 'C:\\U\\AppData\\Local', TEMP: 'C:\\U\\AppData\\Local\\Temp' }, home: 'C:\\U', platform: 'win32' })) for (const d of t.dirs) assert.match(d, /cache|temp|build|dumps|WER/i, d);
});

// ---------- health ----------
test('health findings: quiet when fine, ordered by urgency when not', () => {
  assert.deepEqual(assess(null), []); assert.deepEqual(assess({ disks: [{ name: 'S', health: 'Healthy', wear: 3, temp: 40 }], events: {}, antivirus: { realtime: true, signatureAgeDays: 0 }, uptimeDays: 2 }, { disks: [{ name: 'C', usedGB: 100, freeGB: 100 }] }), []);
  const f = assess({ disks: [{ name: 'S', health: 'Warning', wear: 96 }], events: { diskErrors: 2, updateFailures: 4, updateNames: ['a'], bugchecks: 1 }, crashes: [{ name: 'x.exe', count: 2 }], failedTasks: [{ name: 't' }], antivirus: { realtime: false }, firewallOff: ['Public'], uptimeDays: 20.5, pendingReboot: true }, { disks: [{ name: 'C', usedGB: 250, freeGB: 5 }], startupCount: 30 });
  const codes = f.map((x) => x.code); for (const c of ['disk-unhealthy', 'disk-worn', 'space-critical', 'disk-errors', 'blue-screens', 'antivirus-off', 'firewall-off', 'update-failures', 'pending-reboot', 'app-crashes', 'failed-tasks', 'long-uptime', 'many-startup']) assert.ok(codes.includes(c), c);
  assert.equal(f[0].level, 'error'); assert.equal(f.at(-1).level, 'info');
});
test('why is it slow: names the cause, or nothing', () => {
  const ok = { cpuPct: 8, cpuTop: [{ name: 'a', pct: 3 }], memFreeMB: 32000, memTotalMB: 64000, commitPct: 70, pagesPerSec: 0, diskBusyPct: 2, cpuSpeedPct: 200, freeC: { name: 'C', freeGB: 58, totalGB: 255 }, gpuUtil: 20, vramPct: 30, uptimeDays: 3, startupCount: 9 }; assert.deepEqual(diagnose(ok), []);
  const bad = diagnose({ ...ok, memFreeMB: 2000, pagesPerSec: 5000, cpuPct: 95, diskBusyPct: 100, memTop: [{ name: 'Chrome', mb: 9000 }], freeC: { name: 'C', freeGB: 4, totalGB: 255 }, powerSaver: true }).map((c) => c.code); assert.deepEqual(bad.slice(0, 5), ['memory-full', 'cpu-full', 'disk-busy', 'swapping', 'system-disk-full']); assert.ok(bad.includes('power-saver'));
});

// ---------- apps ----------
const PROCS = [{ pid: 4, ppid: 0, name: 'System', wsMB: 1 }, { pid: 50, ppid: 4, name: 'svchost.exe', wsMB: 100 }, { pid: 60, ppid: 4, name: 'explorer.exe', wsMB: 90 }, { pid: 100, ppid: 60, name: 'chrome.exe', wsMB: 500 }, { pid: 101, ppid: 100, name: 'chrome.exe', wsMB: 700 }, { pid: 200, ppid: 60, name: 'python.exe', wsMB: 9000, cmd: 'python -u "D:\\x\\flatten\\server.py" --port 1' }, { pid: 300, ppid: 50, name: 'powershell.exe', wsMB: 50, cmd: 'powershell -EncodedCommand abc' }, { pid: 301, ppid: 300, name: 'node.exe', wsMB: 80, cmd: 'node bin\\localdeck.js serve' }, { pid: 302, ppid: 301, name: 'powershell.exe', wsMB: 60 }, { pid: 400, ppid: 60, name: 'node.exe', wsMB: 70, cmd: 'node D:\\web\\server.js' }];
test('apps are grouped the way people think of them', () => {
  const g = groupApps(PROCS, new Map([[400, { id: 'web', name: 'My web' }]])); const n = Object.fromEntries(g.map((x) => [x.name, x.mb]));
  assert.equal(g[0].name, 'flatten/server.py (python)'); assert.equal(n['Google Chrome'], 1200); assert.equal(n['My web'], 70); assert.equal(scriptOf('python -m server.main'), 'server.main'); assert.equal(scriptOf('powershell -NoProfile -EncodedCommand AAAA'), null); assert.equal(scriptOf('node'), null);
});
test('ending programs: never Windows, services or LocalDeck and what it runs in', () => {
  const g = groupApps(PROCS, new Map([[400, { id: 'web', name: 'My web' }]])); const end = (k) => canEnd(g.find((x) => x.key === k), PROCS, { selfPid: 301 });
  assert.equal(end('chrome').ok, true); assert.equal(end('windows').code, 'windows'); assert.equal(end('explorer').code, 'windows'); assert.equal(end('svc:web').code, 'service'); assert.equal(end('node:localdeck.js').code, 'localdeck'); assert.equal(end('powershell').code, 'localdeck'); assert.equal(end('nope').code, 'gone');
  assert.deepEqual([...ownTree(PROCS, 301)].sort((a, b) => a - b), [4, 50, 300, 301, 302]);
});

// ---------- network ----------
test('ports: who can reach them, and only new ones are news', () => {
  assert.deepEqual(['127.0.0.1', '::1', '0.0.0.0', '::', '100.100.1.2', '100.128.0.1', '192.168.1.5'].map(scopeOf), ['local', 'local', 'all', 'all', 'tailnet', 'lan', 'lan']);
  const L = [{ addr: '0.0.0.0', port: 445, pid: 4 }, { addr: '127.0.0.1', port: 9, pid: 1 }, { addr: '::', port: 3000, pid: 7 }, { addr: '0.0.0.0', port: 3000, pid: 7 }, { addr: '0.0.0.0', port: 49700, pid: 8 }]; const P = [{ pid: 7, name: 'node.exe' }, { pid: 8, name: 'lsass.exe' }];
  const o = openPorts(L, P, { services: [{ id: 'w', ports: [3000] }] }); assert.deepEqual(o.map((x) => x.key), ['445|system', '3000|node', 'dyn|lsass']); assert.equal(o[1].service, 'w'); assert.equal(o[0].known, 'file-sharing');
  const book = {}; assert.equal(track(o, book).fresh.length, 0); assert.ok(book['3000|node'].ok); const o2 = openPorts([...L, { addr: '0.0.0.0', port: 3389, pid: 7 }, { addr: '0.0.0.0', port: 49999, pid: 8 }], P); const t = track(o2, book); assert.deepEqual(t.fresh.map((p) => [p.port, p.risky]), [[3389, true]]); assert.equal(track(o2, book).fresh.length, 0);
});

// ---------- backups ----------
test('folder backup: copies what changed, keeps replaced versions, never deletes', async () => {
  const a = tmp(); const b = path.join(tmp(), 'copy'); put(path.join(a, 'one.txt'), 10); put(path.join(a, 'sub', 'two.txt'), 20); put(path.join(a, 'node_modules', 'x'), 5);
  const c = { id: 'c', from: a, to: b }; assert.deepEqual([(await compare(c)).files, (await compare(c)).bytes], [2, 30]); assert.equal((await runCopy(c)).copied, 2); assert.equal((await runCopy(c)).copied, 0); assert.ok(!fs.existsSync(path.join(b, 'node_modules')));
  put(path.join(a, 'one.txt'), 99); fs.rmSync(path.join(a, 'sub'), { recursive: true }); const r = await runCopy(c, { now: new Date('2026-01-02T03:04:05Z') }); assert.equal(r.copied, 1); assert.equal(fs.statSync(path.join(b, 'one.txt')).size, 99);
  assert.equal(fs.statSync(path.join(b, OLD, '2026-01-02-03-04-05', 'one.txt')).size, 10); assert.ok(fs.existsSync(path.join(b, 'sub', 'two.txt')), 'deleted at the source, still in the backup'); assert.equal((await runCopy({ ...c, from: path.join(a, 'gone') })).ok, false);
  assert.match(checkCopy({ id: 'x', from: 'C:\\a', to: 'C:\\a\\b' }, 'win32'), /inside the other/); assert.match(checkCopy({ id: 'x', from: 'a', to: 'C:\\b' }, 'win32'), /full paths/); assert.equal(checkCopy({ id: 'x', from: 'C:\\a', to: 'D:\\a', everyDays: 7 }, 'win32'), null);
  assert.deepEqual(atRisk([{ name: 'ok', git: { isRepo: true, remote: 'r' } }, { name: 'c', git: { isRepo: true, remote: 'r', changed: 2 } }, { name: 'n', git: { isRepo: false } }, { name: 'l', git: { isRepo: true } }]).map((x) => x.code), ['no-git', 'no-remote', 'not-committed']);
});

// ---------- automation ----------
test('rules: only harmless actions exist, and mistakes are refused', () => {
  for (const bad of ['trash', 'clean', 'end', 'shutdown', 'restart', 'sleep', 'update', 'deploy']) { assert.ok(!DO.includes(bad)); assert.match(checkRule({ id: 'r', when: { type: 'time', value: '08:00' }, do: { type: bad } }), /unknown action/); }
  const S = { services: [{ id: 'ol' }, { id: 'me', self: true }], modes: [{ id: 'm' }] }; const r = (when, d) => checkRule({ id: 'r', when, do: d }, S);
  assert.equal(r({ type: 'program-running', value: 'HD-Player' }, { type: 'unload', target: 'ol' }), null); assert.equal(r({ type: 'time', value: '08:00' }, { type: 'mode', target: 'm' }), null); assert.match(r({ type: 'disk-below' }, { type: 'notify' }), /number/); assert.match(r({ type: 'time', value: '25:00' }, { type: 'notify' }), /HH:MM/); assert.match(r({ type: 'time', value: '08:00' }, { type: 'stop', target: 'me' }), /unknown service/);
  assert.match(validate(merge(DEFAULTS, { computer: { automations: [{ id: 'x', when: { type: 'time', value: '1' }, do: { type: 'notify' } }], power: { keepAwake: 'maybe' } } })).join(), /HH:MM.*keepAwake/);
});
test('rules fire once per occurrence', async () => {
  let t = Date.parse('2026-01-05T08:00:00'); const ran = []; const a = new Automation({ run: async (r) => { ran.push(r.id); return { ok: true }; }, now: () => new Date(t) }); const running = new Set(); const ctx = () => ({ running, disks: [{ name: 'C', freeGB: 50 }], memFreeMB: 9000, gpu: { totalMB: 10000, usedMB: 1000, tempC: 50 }, statuses: {}, now: new Date(t) });
  const rules = [{ id: 'open', when: { type: 'program-running', value: 'Game.exe' }, do: {}, pauseMin: 1 }, { id: 'closed', when: { type: 'program-closed', value: 'game' }, do: {} }, { id: 'off', enabled: false, when: { type: 'time', value: '08:00' }, do: {} }]; const go = async (n = 1) => { for (let i = 0; i < n; i++) { t += 8000; await a.tick(rules, ctx()); } };
  await go(3); assert.deepEqual(ran, [], 'a program that was never open has not "closed"'); running.add('game'); await go(); assert.deepEqual(ran, [], 'one look is not enough'); await go(5); assert.deepEqual(ran, ['open']); running.clear(); await go(3); assert.deepEqual(ran, ['open', 'closed']); t += 120000; running.add('game'); await go(3); assert.deepEqual(ran, ['open', 'closed', 'open']);
  assert.equal(holds({ type: 'disk-below', value: 60 }, ctx()), true); assert.equal(holds({ type: 'vram-below', value: 5 }, ctx()), false); assert.equal(holds({ type: 'time', value: '08:00', days: ['sun'] }, ctx()), false);
});

// ---------- parsing ----------
test('winget, apt and wake-on-LAN', () => {
  const w = parseWinget('Name                    Id                    Version        Available   Source\n-----------\nGit                     Git.Git               2.55.0.3       2.56.1.2    winget\nMicrosoft Visual C++ v14 Redistributable (x64) - 14.5 Microsoft.VCRedist.2015+.x64 14.52.0 14.53.0 winget\nWindows 終端機          Microsoft.WindowsTerminal 1.25.1 1.25.2 winget\nOld thing  Some.Old  < 1.2  1.3  winget\n14 upgrades available.\n');
  assert.deepEqual(w.map((x) => [x.name, x.id, x.from, x.to]), [['Git', 'Git.Git', '2.55.0.3', '2.56.1.2'], ['Microsoft Visual C++ v14 Redistributable (x64) - 14.5', 'Microsoft.VCRedist.2015+.x64', '14.52.0', '14.53.0'], ['Windows 終端機', 'Microsoft.WindowsTerminal', '1.25.1', '1.25.2'], ['Old thing', 'Some.Old', '< 1.2', '1.3']]);
  assert.deepEqual(parseApt('Listing...\ncurl/noble-updates 8.5.0-2 amd64 [upgradable from: 8.5.0-1]\n'), [{ id: 'curl', name: 'curl', from: '8.5.0-1', to: '8.5.0-2', source: 'apt' }]); assert.equal(wakePacket('aa:bb:cc:dd:ee:ff').length, 102); assert.equal(wakePacket('nope'), null);
});

// ---------- the whole thing, on a pretend machine ----------
function rig(over = {}) {
  const dir = tmp(); const file = path.join(dir, 'cfg', 'config.json'); fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, JSON.stringify({ auth: { token: 't' }, services: [{ id: 'web', name: 'Web', startup: { type: 'none' } }], peers: [{ name: 'nas', url: 'http://nas', mac: 'aa:bb:cc:dd:ee:ff' }], ...over }));
  const config = loadConfig(file, {}); const hub = new Hub(config, { logger: quiet }); const did = []; const home = path.join(dir, 'home'); fs.mkdirSync(path.join(home, 'stuff'), { recursive: true }); const drive = dir[0];
  const sys = { home, platform: process.platform, env: { LOCALAPPDATA: path.join(home, 'AppData', 'Local'), TEMP: path.join(home, 'AppData', 'Local', 'Temp') }, bins: [{ drive, bytes: 0, items: 3, maxMB: 1, bypass: false, sizeGB: 100 }], drives: () => [dir], scan: (r, o) => scanNode(r, { ...o, minDir: 1, minFile: 1 }), binInfo: async () => sys.bins,
    trash: async (ps) => { did.push(['trash', ...ps]); for (const p of ps) fs.rmSync(p, { recursive: true }); return ps.map((path_) => ({ path: path_, code: 0, gone: true })); }, remove: async (p) => { did.push(['remove', p]); fs.rmSync(p, { recursive: true }); }, emptyBin: async (d) => { did.push(['empty', d]); return { ok: true }; }, health: async () => ({ disks: [], events: {}, letters: [] }), sample: async () => ({ cpuPct: 5, procs: [{ pid: 100, pct: 50 }], memFreeMB: 100, memTotalMB: 1000 }),
    startup: async () => [{ source: 'user', name: 'Steam', command: '"C:\\S\\steam.exe" -silent', enabled: true }, { source: 'machine', name: 'Sec', command: 'x', enabled: true }], setStartup: async (e, on) => { did.push(['startup', e.name, on]); return { ok: true }; }, updates: async () => ({ ok: true, canInstall: true, items: [{ id: 'A.B', name: 'Chrome', from: '1', to: '2', source: 'winget' }] }), update: async (i) => { did.push(['update', i.id]); return { ok: true }; }, power: async (a) => { did.push(['power', a]); return { ok: true }; }, stayAwake: () => { did.push(['awake']); return () => did.push(['asleep-ok']); }, wake: async (m) => { did.push(['wake', m]); return { ok: true }; }, end: async (pid, f) => { did.push(['end', pid, f]); }, alive: () => false, sleep: async () => {} };
  const c = new Computer(hub, { sys }); hub.computer = c; hub.snap = { processes: PROCS, listen: [], disks: [], gpuProcesses: [] }; hub.state.disks = []; c.setMem({ totalMB: 1000, freeMB: 500 }); c.observe({ statuses: {}, disks: [], gpu: null, now: new Date() });
  return { dir, home, hub, c, sys, did, config, finish: async () => { for (const j of c.jobs) await j.done; } };
}

test('a new open port is an alert only while it stays open', () => {
  const { c, hub, config } = rig(); const look = (...ports) => { hub.snap = { ...hub.snap, listen: ports.map((port) => ({ addr: '0.0.0.0', port, pid: PROCS[0].pid })) }; c.observe({ statuses: {}, disks: [], gpu: null, now: new Date() }); return c.alerts(new Date()).filter((a) => a.tk === 'al_port').map((a) => a.v.n); };
  look(4000); assert.deepEqual(look(4000, 4001), [], 'nobody is told unless they asked for it'); c.knowPort(c.ports.find((p) => p.port === 4001).key); config.computer = { ...config.computer, portAlerts: true }; c.portBook = {};
  assert.deepEqual(look(4000), [], 'the first look is the baseline'); assert.deepEqual(look(4000, 4001), [4001]); assert.deepEqual(look(4000), [], 'closed again'); assert.deepEqual(look(4000, 4001), [4001]);
  c.knowPort(c.ports.find((p) => p.port === 4001).key); assert.deepEqual(look(4000, 4001), []);
});

test('deleting: planned, checked twice, to the recycle bin, and only what was shown', async () => {
  const { home, c, did, sys, finish: done, config } = rig(); const f = put(path.join(home, 'stuff', 'big.iso'), 1000); const keep = put(path.join(home, 'stuff', 'keep.txt'), 5);
  const p = await c.prepare('trash', { paths: [f, path.join(home, 'none'), home, config.__file] }); assert.equal(p.preview.bytes, 1000); assert.deepEqual(p.preview.blocked.map((b) => b.code), ['missing', 'home', 'other-user']); assert.equal(did.length, 0, 'planning changes nothing');
  assert.equal((await c.run('made-up')).code, 'expired'); const r = await c.run(p.id); assert.ok(r.job); await done(); assert.deepEqual(did, [['trash', f]]); assert.ok(fs.existsSync(keep)); assert.equal((await c.run(p.id)).ok, false, 'not twice');
  // changed since the person looked
  const g = put(path.join(home, 'stuff', 'g.bin'), 10, 30); const q = await c.prepare('trash', { paths: [g] }); put(g, 10); await c.run(q.id); await done(); assert.ok(fs.existsSync(g)); assert.match(c.jobs[0].result.message, /changed/);
  if (process.platform === 'win32') {
    // larger than the bin: Windows would silently destroy it, so refuse; forever needs an acknowledgement
    const h = put(path.join(home, 'stuff', 'h.bin'), 2 * 1048576); const no = await c.prepare('trash', { paths: [h] }); assert.equal(no.error, 'too-big-for-bin'); sys.bins[0].maxMB = 100; sys.bins[0].bypass = true; assert.equal((await c.prepare('trash', { paths: [h] })).error, 'too-big-for-bin'); const saved = sys.bins; sys.bins = null; assert.match((await c.prepare('trash', { paths: [h] })).error, /recycle bin/); sys.bins = saved;
    const y = await c.prepare('trash', { paths: [h], forever: true }); assert.equal(y.needsAck, true); assert.equal((await c.run(y.id)).code, 'needs-ack'); assert.ok(fs.existsSync(h)); await c.run(y.id, { ack: true }); await done(); assert.deepEqual(did.at(-1), ['remove', h]);
  }
  sys.bins[0].bypass = false; const link = path.join(home, 'stuff', 'l'); fs.symlinkSync(path.join(home, 'stuff'), link, 'junction'); assert.equal((await c.prepare('trash', { paths: [link] })).blocked[0].code, 'link'); assert.equal((await c.prepare('trash', { paths: [path.join(link, 'keep.txt')] })).preview.items[0].path, keep, 'links are resolved to the real place');
  assert.equal((await c.prepare('trash', { paths: [] })).error, 'nothing selected'); assert.equal((await c.prepare('format', {})).error, 'unknown action format');
});

test('pressed twice: one look, one job', async () => {
  const { home, c, finish: done } = rig(); const win = process.platform === 'win32'; const pip = win ? path.join(home, 'AppData', 'Local', 'pip', 'Cache') : path.join(home, process.platform === 'darwin' ? 'Library/Caches' : '.cache', 'pip'); put(path.join(pip, 'http', 'a'), 500);
  let looks = 0; const plan = c.planClean.bind(c); c.planClean = async (q, look) => { looks++; await new Promise((ok) => setTimeout(ok, 40)); return plan(q, look); };
  const a = c.prepare('clean', { ids: ['pip'] }); const b = c.prepare('clean', { ids: ['pip'] }); assert.deepEqual(c.looking().map((x) => x.kind), ['clean']); const [x, y] = await Promise.all([a, b]); assert.equal(x.id, y.id); assert.equal(looks, 1); assert.deepEqual(c.looking(), []);
  assert.equal((await c.prepare('clean', { ids: ['pip'] })).id, x.id, 'the page was loaded anew: the same answer'); assert.equal((await c.prepare('clean', { ids: ['pip', 'npm'] })).id !== x.id, true, 'another choice is another look'); assert.equal(looks, 2);
  let go; const hold = new Promise((ok) => { go = ok; }); const real = c.runClean.bind(c); c.runClean = async (p, job) => { await hold; return real(p, job); };
  const other = await c.prepare('clean', { ids: ['pip'] }); const r = await c.run(x.id); assert.ok(r.job); assert.equal((await c.prepare('clean', { ids: ['pip'] })).job, r.job); const no = await c.run(other.id); assert.equal(no.code, 'already-running'); assert.equal(no.job, r.job); go(); await done(); const j = c.jobs[0]; assert.equal(j.status, 'done'); assert.equal(j.result.freed, 500); assert.equal(j.freed, 500);
  assert.equal((await c.prepare('clean', { ids: ['pip'] })).error, 'already-clean', 'after the work the old answer is not used again');
});

test('scan, drill down, forget what was deleted', async () => {
  const { dir, home, c, finish: done, hub } = rig(); put(path.join(home, 'stuff', 'film.mkv'), 40000); assert.equal(c.disk(dir).scan, null); assert.equal(c.scan('Z:\\nope').ok, false); assert.equal(c.scan(dir).ok, true); assert.equal(c.scan(dir).ok, false, 'one at a time'); await done();
  const d = c.disk(dir); assert.equal(d.biggest[0].name, 'film.mkv'); assert.equal(d.biggest[0].can, true); const before = d.scan.total; const p = await c.prepare('trash', { paths: [d.biggest[0].path], forever: true }); await c.run(p.id, { ack: true }); await done(); assert.ok(c.disk(dir).scan.total <= before - 40000); assert.equal(new Computer(hub, { sys: c.sys }).disk(dir).scan.files, c.disk(dir).scan.files, 'kept on disk');
});

test('clean, end, startup, update, power, wake: each needs its own plan', async () => {
  const { home, c, did, finish: done } = rig(); const win = process.platform === 'win32';
  const pip = win ? path.join(home, 'AppData', 'Local', 'pip', 'Cache') : path.join(home, process.platform === 'darwin' ? 'Library/Caches' : '.cache', 'pip'); put(path.join(pip, 'http', 'a'), 500); const other = put(path.join(pip, '..', 'keep'), 5);
  const p = await c.prepare('clean', { ids: ['pip', 'npm', '../x'] }); assert.equal(p.preview.bytes, 500); put(path.join(pip, 'new'), 5); await c.run(p.id); await done(); assert.deepEqual(fs.readdirSync(pip), ['new']); assert.ok(fs.existsSync(other)); assert.equal(c.jobs[0].result.freed, 500);
  did.length = 0; const e = await c.prepare('end', { key: 'chrome' }); assert.equal(e.preview.count, 2); assert.equal(e.needsAck, false); await c.run(e.id); await done(); assert.deepEqual(did, [['end', 100, false], ['end', 101, false]]); assert.equal((await c.prepare('end', { key: 'chrome', force: true })).needsAck, true); assert.equal((await c.prepare('end', { key: 'windows' })).error, 'blocked');
  did.length = 0; const s = await c.prepare('startup', { id: 'user||Steam', on: false }); await c.run(s.id); assert.deepEqual(did, [['startup', 'Steam', false]]); assert.equal((await c.prepare('startup', { id: 'machine||Sec', on: false })).error, 'needs-admin');
  did.length = 0; await c.refreshUpdates(); const u = await c.prepare('update', { ids: ['A.B', 'evil'] }); assert.deepEqual(u.preview.running, ['Chrome']); await c.run(u.id); await done(); assert.deepEqual(did, [['update', 'A.B']]);
  did.length = 0; const w = await c.prepare('power', { action: 'shutdown', delaySec: 1 }); assert.equal(w.preview.sec, 30, 'never less than 30 s'); await c.run(w.id); assert.equal(did.length, 0); assert.equal(c.powerInfo().pending.action, 'shutdown'); assert.equal(c.cancelPower().ok, true); assert.equal(c.cancelPower().ok, false); assert.equal(did.length, 0); assert.equal((await c.prepare('power', { action: 'format' })).error, 'unknown action');
  await c.run((await c.prepare('power', { action: 'wake', mac: 'nas' })).id); assert.deepEqual(did, [['wake', 'aa:bb:cc:dd:ee:ff']]); assert.match((await c.prepare('power', { action: 'wake', mac: 'other' })).error, /MAC/);
  const b = await c.prepare('bin', { drive: c.sys.bins[0].drive }); assert.equal(b.needsAck, true); assert.equal((await c.run(b.id)).ok, false);
});

test('memory warnings, keep awake, sleeping on time, new ports, slow check', async () => {
  const { c, did, hub, config } = rig({ computer: { power: { keepAwake: 'busy', sleepAt: [{ at: '02:00' }] }, automations: [] } }); const go = (now = new Date()) => c.observe({ statuses: {}, disks: [], gpu: null, now });
  c.setMem({ totalMB: 1000, freeMB: 20 }); go(); go(); assert.ok(!c.alerts().some((a) => a.key === 'ram-low')); go(); assert.ok(c.alerts().some((a) => a.key === 'ram-low')); assert.ok(c.memHistory.length >= 3);
  hub.scheduler.last = { demands: [{ owner: 'web', reason: 'x' }] }; go(); assert.deepEqual(did.at(-1), ['awake']); const night = new Date(2026, 0, 5, 2, 0, 10); go(night); assert.equal(c.pendingPower, null, 'busy: does not go to sleep'); hub.scheduler.last = null; go(new Date(2026, 0, 6, 2, 0, 10)); assert.deepEqual(did.at(-1), ['asleep-ok']); assert.equal(c.pendingPower.action, 'sleep'); c.cancelPower(); go(new Date(2026, 0, 6, 2, 0, 20)); assert.equal(c.pendingPower, null, 'once a night');
  hub.snap.listen = [{ addr: '0.0.0.0', port: 445, pid: 4 }]; go(); hub.snap.listen.push({ addr: '0.0.0.0', port: 5000, pid: 200 }); go(); hub.config.computer = { ...hub.config.computer, portAlerts: true }; const a = c.alerts().filter((x) => x.key.startsWith('port-')); assert.equal(a.length, 1); assert.match(a[0].title, /5000/); c.knowPort('5000|python'); assert.equal(c.alerts().filter((x) => x.key.startsWith('port-')).length, 0);
  const s = await c.checkSlow(); assert.equal(s.causes[0].code, 'memory-tight'); assert.equal(s.facts.cpuTop[0].name, 'Google Chrome'); config.computer.enabled = false; go(); assert.deepEqual(c.alerts(), []); assert.match((await c.prepare('trash', { paths: ['x'] })).error, /off/); c.stop();
});

test('API: login, header, two steps, settings', async () => {
  const { c, hub, config, home, did, finish: done } = rig(); const server = createServer({ hub, config, logger: quiet }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}/api/computer`; const H = { authorization: 'Bearer t', 'x-localdeck': '1', 'content-type': 'application/json' };
  const call = async (m, p, b, h = H) => { const r = await fetch(base + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); return [r.status, await r.json().catch(() => null)]; };
  try {
    for (const p of ['', '/disk', '/cleanup', '/apps', '/startup', '/updates', '/network', '/backup', '/power', '/automation', '/jobs', '/memory']) { assert.equal((await call('GET', p, null, {}))[0], 401, p); const [s, j] = await call('GET', p); assert.equal(s, 200, p); assert.ok(j !== null); }
    const f = put(path.join(home, 'stuff', 'x.bin'), 100); assert.equal((await call('POST', '/prepare', { kind: 'trash', paths: [f] }, { authorization: 'Bearer t' }))[0], 403); const [s, plan] = await call('POST', '/prepare', { kind: 'trash', paths: [f] }); assert.equal(s, 200); assert.equal(plan.payload, undefined);
    assert.equal((await call('POST', '/run', { id: plan.id }, {}))[0], 401); assert.equal((await call('POST', '/run', { kind: 'trash', paths: [f] }))[0], 409, 'there is no way to run without a plan'); assert.ok(fs.existsSync(f)); assert.equal((await call('POST', '/run', { id: plan.id }))[0], 202); await done(); assert.ok(!fs.existsSync(f)); assert.equal(did.length, 1);
    assert.equal((await call('POST', '/prepare', { kind: 'trash', paths: [home] }))[0], 409);
    const from = path.join(home, 'stuff'); const [ps, pj] = await call('PUT', '/settings', { backups: [{ id: 'b', from, to: from }] }); assert.equal(ps, 400); assert.match(pj.error, /inside the other/); assert.equal((await call('PUT', '/settings', { automations: [{ id: 'r', when: { type: 'time', value: '08:00' }, do: { type: 'shutdown' } }] }))[0], 400);
    assert.equal((await call('PUT', '/settings', { backups: [{ id: 'b', name: 'B', from, to: path.join(home, 'copy'), everyDays: 7 }], automations: [{ id: 'r', when: { type: 'service-down', value: 'web' }, do: { type: 'start', target: 'web' } }] }))[0], 200); assert.equal(c.copies()[0].overdue, true); const [, cp] = await call('POST', '/prepare', { kind: 'copy', id: 'b' }); assert.equal((await call('POST', '/run', { id: cp.id }))[0], 202); await done(); assert.equal(c.copies()[0].overdue, false);
    // renaming and removing a service follows through to the rules
    hub.updateService('web', { id: 'site', name: 'S' }); assert.deepEqual([config.computer.automations[0].when.value, config.computer.automations[0].do.target], ['site', 'site']); hub.removeService('site'); assert.deepEqual(config.computer.automations, []); assert.equal(config.computer.backups.length, 1);
    assert.equal(config.computer.portAlerts, false); assert.equal((await call('PUT', '/settings', { portAlerts: true }))[1].computer.portAlerts, true); assert.equal(config.computer.backups.length, 1, 'the rest stays');
    assert.equal((await call('PUT', '/settings', { enabled: false }))[0], 200); assert.deepEqual((await call('GET', ''))[1], { enabled: false }); assert.equal((await call('POST', '/prepare', { kind: 'power', action: 'shutdown' }))[0], 409);
  } finally { server.close(); c.stop(); }
});

test('what starts with the computer goes by a name people know', () => {
  const edge = { name: 'MicrosoftEdgeAutoLaunch_B020ED3C4972B8213FAE50EBD83FD658', command: '"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --no-startup-window' };
  assert.equal(startName(edge), 'Microsoft Edge'); assert.equal(startName({ ...edge, product: 'Edge Beta' }), 'Edge Beta'); assert.equal(startName({ name: 'electron.app.Player Services', command: 'C:\\x\\p.exe' }), 'Player Services');
  assert.equal(startName({ name: 'SecurityHealth', product: 'Microsoft® Windows® Operating System', command: 'C:\\Windows\\system32\\SecurityHealthSystray.exe' }), 'SecurityHealth'); assert.equal(startName({ name: 'Tunnel.lnk', product: 'Something else', command: 'x' }), 'Tunnel'); assert.equal(startName({ name: 'Task-S-1-5-21-1-2-3', command: 'x' }), 'Task');
  assert.equal(runsOf('wscript.exe //B "D:\\p\\my_watchdog.vbs"'), 'my_watchdog.vbs'); assert.equal(runsOf('D:\\p\\pythonw.exe -m site.live'), 'site.live'); assert.equal(runsOf('powershell.exe -NoProfile -File "D:\\p\\sync now.ps1" -x'), 'now.ps1'); assert.equal(runsOf('powershell -EncodedCommand AAA'), '');
});
test('memory of a start-up entry: its own processes and what runs from its folder, nothing of a neighbour', () => {
  const p = [{ name: 'steam.exe', exe: 'C:\\Program Files (x86)\\Steam\\steam.exe', wsMB: 100 }, { name: 'steamwebhelper.exe', exe: 'C:\\Program Files (x86)\\Steam\\bin\\steamwebhelper.exe', wsMB: 300 }, { name: 'other.exe', exe: 'C:\\Program Files (x86)\\SteamX\\other.exe', wsMB: 50 }, { name: 'svchost.exe', exe: 'C:\\Windows\\system32\\svchost.exe', wsMB: 900 }, { name: 'tray.exe', exe: 'C:\\Windows\\system32\\tray.exe', wsMB: 7 }, { name: 'root.exe', exe: 'C:\\Program Files\\root.exe', wsMB: 3 }];
  assert.equal(nowOf('"C:\\Program Files (x86)\\Steam\\steam.exe" -silent', p), 400); assert.equal(nowOf('C:\\Windows\\system32\\tray.exe', p), 7); assert.equal(nowOf('"C:\\Gone\\gone.exe"', p), 0); assert.equal(nowOf('"C:\\Tools\\root.exe"', p), 3);
});
