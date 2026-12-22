import test from 'node:test';
import assert from 'node:assert/strict';
import { activeWindows, inferWindows } from '../src/gpu/schedule.js';
import { readMarkdownTable, checkExposure, suggestPort, registryDrift } from '../src/rules.js';
import { resolveStatus } from '../src/services.js';
import { parseNetstat } from '../src/platform/windows.js';
import { parseGpuCsv } from '../src/collectors/gpu.js';
import { parseGitStatus, classifyDir, redactRemote, discoverProjects } from '../src/collectors/projects.js';
import { parseServe } from '../src/collectors/tailscale.js';
import { evaluate, AlertBook } from '../src/alerts.js';
import { cleanupCandidates, projectFindings } from '../src/maintenance.js';
import { merge, validate, DEFAULTS } from '../src/config.js';

test('reservation windows honour days, lead time and midnight', () => {
  const w = [{ for: 'nobook', days: ['tue'], start: '09:00', end: '12:00', leadMin: 10 }];
  assert.equal(activeWindows(w, new Date('2026-12-22T08:55:00')).length, 1); // Tuesday, inside lead time
  assert.equal(activeWindows(w, new Date('2026-12-22T08:45:00')).length, 0);
  assert.equal(activeWindows(w, new Date('2026-12-22T12:00:00')).length, 0);
  assert.equal(activeWindows(w, new Date('2026-12-23T10:00:00')).length, 0); // Wednesday
  const night = [{ for: 'x', days: ['mon'], start: '23:00', end: '01:00', leadMin: 0 }];
  assert.equal(activeWindows(night, new Date('2026-12-22T00:30:00')).length, 1); // Tuesday 00:30, from Monday
  assert.equal(activeWindows([{ ...w[0], enabled: false }], new Date('2026-12-22T10:00:00')).length, 0);
});

test('windows are inferred from repeated sessions only', () => {
  // local wall-clock times: windows are about the hours on this machine's clock
  const s = [];
  for (const d of ['2026-11-24', '2026-12-01', '2026-12-08', '2026-12-15']) s.push({ course_id: 'ml', started_at: `${d}T09:10:00`, duration_s: 2.5 * 3600 });
  s.push({ course_id: 'once', started_at: '2026-12-10T14:00:00', duration_s: 3600 });
  s.push({ course_id: 'ml', started_at: '2026-12-16T09:10:00', duration_s: 60 }); // short test
  const w = inferWindows(s, { now: new Date('2026-12-20T00:00:00') });
  assert.equal(w.length, 1);
  assert.equal(w[0].start, '09:00');
  assert.equal(w[0].end, '12:00');
  assert.deepEqual(w[0].days, ['tue']);
  assert.equal(w[0].seen, 4);
});

const MD = `# x\n## 服務\n\n| 服務 | 資料夾 | 本機埠 | 怎麼啟動 | 備註 |\n|---|---|---|---|---|\n| nobook | D:\\p\\nobook | 8000 | task | |\n| NM | D:\\p\\nm | 8766, 8767 | lnk | |\n\n## Tailscale serve（x）\n\n| HTTPS 埠 | 轉到 | 服務 | 誰連得到 |\n|---|---|---|---|\n| 443 | http://localhost:8000 | nobook | tailnet |\n| 10000 | http://127.0.0.1:8767 | NM | **公開（Funnel）** |\n`;

test('markdown registry tables parse', () => {
  const rows = readMarkdownTable(MD, '服務');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][2], '8766, 8767');
});

test('exposure rules catch a hijacked 443 and an unexpected Funnel', () => {
  const registry = { services: [], serves: [{ httpsPort: 443, target: 'http://localhost:8000', funnel: false }] };
  const services = [{ id: 'nobook', ports: [8000] }];
  const rules = { reservedHttpsPorts: { 443: 'nobook' }, funnelAllowed: [10000] };
  const ok = checkExposure({ serve: [{ httpsPort: 443, proxy: 'http://localhost:8000', funnel: false }], rules, services, registry });
  assert.equal(ok.length, 0);
  const bad = checkExposure({ serve: [{ httpsPort: 443, proxy: 'http://127.0.0.1:3187', funnel: true }], rules, services, registry });
  assert.ok(bad.some((e) => e.key === 'reserved-443' && e.level === 'error'));
  assert.ok(bad.some((e) => e.key === 'funnel-443'));
});

test('free port suggestion skips anything in use or registered', () => {
  const p = suggestPort({ from: 8800, services: [{ ports: [8800] }], listen: [{ port: 8801 }], serve: [{ httpsPort: 8802 }], registry: { services: [{ ports: [8803] }], serves: [] }, count: 2 });
  assert.deepEqual(p, [8804, 8805]);
});

test('registry drift lists both directions', () => {
  const d = registryDrift({ services: [{ name: 'a', ports: [1] }], serves: [] }, [{ id: 'b', ports: [2] }]);
  assert.equal(d.length, 2);
});

test('process attribution: port owners, their children, longest match; VRAM summed', () => {
  const services = [
    { id: 'cabine', ports: [3187], match: ['d:\\project\\closet-ai'] },
    { id: 'flatten', ports: [3190], match: ['d:\\project\\closet-ai\\flatten'] },
    { id: 'quota', match: ['d:\\project\\claudequota'] },
  ];
  const snap = {
    processes: [
      { pid: 10, ppid: 1, name: 'node.exe', cmd: 'node server.js' },
      { pid: 11, ppid: 10, name: 'python.exe', cmd: 'python D:\\project\\closet-ai\\flatten\\server.py' },
      { pid: 12, ppid: 10, name: 'conhost.exe' },
      { pid: 20, ppid: 1, name: 'wscript.exe', cmd: 'wscript D:\\project\\ClaudeQuota\\x.vbs' },
      { pid: 30, ppid: 1, name: 'tailscaled.exe' },
    ],
    listen: [{ port: 3187, pid: 10 }, { port: 3190, pid: 11 }, { port: 3187, pid: 30 }],
    gpuProcesses: [{ pid: 10, dedicatedMB: 4000 }, { pid: 11, dedicatedMB: 300 }, { pid: 99, dedicatedMB: 500 }],
  };
  const r = resolveStatus(services, snap);
  assert.equal(r.services.cabine.vramMB, 4000);
  assert.equal(r.services.flatten.vramMB, 300);
  assert.ok(r.services.cabine.pids.includes(12));
  assert.equal(r.services.quota.up, true);
  assert.equal(r.unclaimedVramMB, 500);
});

test('parsers: netstat, nvidia-smi, git, tailscale serve', () => {
  const ns = parseNetstat('  TCP    0.0.0.0:8000   0.0.0.0:0   LISTENING   42\n  TCP  [::]:3187  [::]:0  LISTENING  7\n  TCP 1.2.3.4:5 6.7.8.9:10 ESTABLISHED 3');
  assert.deepEqual(ns, [{ addr: '0.0.0.0', port: 8000, pid: 42 }, { addr: '::', port: 3187, pid: 7 }]);
  const g = parseGpuCsv('NVIDIA GeForce RTX 4070 Ti, 12282, 4506, 3, 41, 21.5, 285.0\n');
  assert.equal(g[0].totalMB, 12282); assert.equal(g[0].powerW, 21.5);
  const gs = parseGitStatus('# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n1 .M N... 1 2 3 4 5 a.js\n? b.txt\n');
  assert.deepEqual(gs, { branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1, changed: 1, untracked: 1 });
  const sv = parseServe({ Web: { 'h.ts.net:443': { Handlers: { '/': { Proxy: 'http://localhost:8000' } } } }, AllowFunnel: { 'h.ts.net:443': true } });
  assert.deepEqual(sv, [{ httpsPort: 443, host: 'h.ts.net', proxy: 'http://localhost:8000', funnel: true }]);
  assert.equal(classifyDir('node_modules'), 'node_modules');
  assert.equal(classifyDir('yolo_env'), 'venv');
  assert.equal(classifyDir('models'), 'models');
  assert.equal(classifyDir('src'), null);
  assert.equal(redactRemote('https://user:tok@github.com/a/b.git'), 'https://github.com/a/b.git');
});

test('project discovery groups folders of projects', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-')); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'app')); fs.writeFileSync(path.join(root, 'app', 'package.json'), '{}');
  fs.mkdirSync(path.join(root, 'group', 'a'), { recursive: true }); fs.writeFileSync(path.join(root, 'group', 'a', 'README.md'), '');
  fs.mkdirSync(path.join(root, '_archive', 'old'), { recursive: true }); fs.writeFileSync(path.join(root, '_archive', 'old', 'README.md'), '');
  const p = discoverProjects({ projectRoots: [root] });
  assert.deepEqual(p.map((x) => [x.name, x.group]).sort(), [['a', 'group'], ['app', null]]);
});

test('alerts fire after N ticks and resolve once', () => {
  const events = [];
  const book = new AlertBook({ onChange: (a) => events.push(`${a.state}:${a.key}`) });
  const cur = evaluate({ gpu: { usedMB: 11800, totalMB: 12000 }, statuses: { a: { up: false, ports: [{ port: 1, up: false }] } }, services: [{ id: 'a' }], disks: [{ name: 'C', usedGB: 240, freeGB: 10 }], exposure: [] });
  book.update(cur); book.update(cur);
  assert.deepEqual(events.sort(), ['fired:disk-C', 'fired:down-a', 'fired:vram-high'].sort());
  book.update([]);
  assert.equal(events.filter((e) => e.startsWith('resolved')).length, 3);
});

test('maintenance: idle venvs and unpushed work are reported', () => {
  const now = Date.parse('2026-12-21');
  const projects = [{ id: 'y', name: 'y', git: { isRepo: true, ahead: 1, changed: 0, untracked: 0, remote: 'x', lastCommitAt: '2026-01-01' }, size: { buckets: [{ kind: 'venv', path: 'D:/y/yolo_env', bytes: 5e9, newest: Date.parse('2026-10-01') }], bigLogs: [] } }];
  assert.equal(cleanupCandidates(projects, { now }).length, 1);
  const f = projectFindings(projects, { now });
  assert.ok(f.some((x) => x.kind === 'unpushed'));
  assert.ok(f.some((x) => x.kind === 'idle'));
});

test('config merge and validation', () => {
  const c = merge(DEFAULTS, { services: [{ id: 'Bad Id' }], gpu: { windows: [{ for: 'nope', start: '9:00', end: '10:00' }] } });
  assert.equal(c.gpu.safetyMB, 600);
  const e = validate(c);
  assert.ok(e.length >= 2);
});

test('inferWindows merges a class that drifts between neighbouring slots', async () => {
  const now = new Date('2026-12-20T12:00:00');
  const mk = (month, d, h, m) => ({ course_id: 'net', started_at: new Date(2026, month, d, h, m).toISOString(), duration_s: 6000 });
  // Tuesdays: two weeks around 14:05, two weeks around 15:02
  const w = inferWindows([mk(10, 24, 15, 2), mk(11, 1, 14, 5), mk(11, 8, 14, 5), mk(11, 15, 15, 2)], { now, minCount: 3 });
  assert.equal(w.length, 1);
  assert.equal(w[0].start, '14:00');
  assert.equal(w[0].seen, 4);
});

test('inferWindows ignores a forgotten long recording when picking the end', () => {
  const now = new Date('2026-12-20T12:00:00');
  const mk = (d, dur) => ({ course_id: 'mis', started_at: new Date(2026, 10, d, 13, 20).toISOString(), duration_s: dur });
  const w = inferWindows([mk(2, 6600), mk(9, 6600), mk(16, 6600), mk(23, 6600), mk(30, 4 * 3600)], { now, minCount: 3 });
  assert.equal(w[0].end, '15:30'); // 13:20 + 110 min, rounded up; the 4 h outlier would give 17:30
});
