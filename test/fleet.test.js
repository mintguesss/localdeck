// All computers at once: what each tells the others, the same project in two
// places, outages, the search, and LocalDeck updating itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Fleet, PeerLog, brief, index, repoKey } from '../src/fleet.js';
import { Updater, supervised } from '../src/update.js';
import { parseGitStatus } from '../src/collectors/projects.js';
import { DemoHub, demoConfig } from '../src/demo.js';
import { older, asksSomething, needsOf, sameProjects, search } from '../web/compare.js';

test('which version is the older one', () => {
  assert.equal(older('0.9.2', '0.10.0'), true); assert.equal(older('0.17.0', '0.16.4'), false); assert.equal(older('0.17.0', '0.17.0'), false); assert.equal(older('', '0.1.0'), true); assert.equal(older('1.0', '1.0.1'), true);
});

test('the same repository, however its address is written', () => {
  for (const u of ['https://github.com/Me/App.git', 'git@github.com:me/app.git', 'ssh://git@github.com/me/app', 'https://github.com/me/app/', 'https://token@github.com/me/app.git', 'ssh://git@github.com:22/me/app.git']) assert.equal(repoKey(u), 'github.com/me/app', u);
  assert.equal(repoKey('git@git.example.org:team/x.git'), 'git.example.org/team/x'); for (const u of [null, '', 'C:\\code\\app', 'app']) assert.equal(repoKey(u), null, String(u));
  assert.equal(parseGitStatus(`# branch.oid ${'a'.repeat(40)}\n# branch.head main\n`).head, 'a'.repeat(40)); assert.equal(parseGitStatus('# branch.oid (initial)\n').head, undefined);
});

test('demo: nothing of the real computer is in it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-demo-')); const hub = new DemoHub(demoConfig(dir)); try { await hub.refreshProjects(); await hub.tick(); const all = JSON.stringify([await hub.fleet.all(), await hub.fleet.find(), hub.demoSetup(''), hub.demoSetup('laptop'), hub.links.name()]).toLowerCase(); assert.ok(all.includes('demo-box')); for (const real of [os.hostname(), os.userInfo().username]) if (real.length > 3) assert.ok(!all.includes(real.toLowerCase()), real); } finally { hub.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});

const hubOf = (o = {}) => ({ config: { peers: [] }, services: [{ id: 'web', name: 'Web', ports: [80] }, { id: 'db', name: 'DB' }, { id: 'x', optional: true }], state: { at: '2026-12-25T00:00:00Z', host: 'desk', statuses: { web: { up: true } }, alerts: [{ key: 'a', level: 'warn', title: 'T', body: 'B', secret: 'no' }] }, links: { name: () => 'desk' }, peers: {},
  projects: [{ id: 'app', name: 'App', path: 'C:\\secret\\path', git: { isRepo: true, remote: 'https://github.com/me/app', head: 'aa', branch: 'main', ahead: 0, behind: 2, changed: 1, untracked: 1, lastCommitSubject: 'fix' } }, { id: 'plain', name: 'Plain', path: 'C:\\p', git: { isRepo: false } }],
  todos: { all: () => ({ app: [{ id: 't1', text: 'write docs', at: 'x' }, { id: 't2', text: 'old', doneAt: 'x' }] }) }, aiSessionList: () => [{ key: 'k', title: 'Talk', state: 'waiting', needs: 'ok', cwd: 'C:\\secret' }, { key: 'j', job: 'x', state: 'busy' }], aiRecent: () => [{ key: 'k', title: 'Talk' }, { key: 'r', title: 'Older' }], models: { groups: [{ id: 'm1', name: 'flux' }] }, ...o });

test('what a computer says about itself: enough, and no paths', () => {
  const b = brief(hubOf()); assert.deepEqual(b.services, { up: 1, total: 2, down: [{ id: 'db', name: 'DB' }] }); assert.equal(b.ai.length, 1); assert.deepEqual(b.todos.map((x) => [x.project, x.text]), [['App', 'write docs']]); assert.deepEqual([b.projects[0].key, b.projects[0].dirty, b.projects[0].behind], ['github.com/me/app', 2, 2]); assert.equal(b.projects.length, 1);
  assert.ok(!/secret/.test(JSON.stringify(b)), JSON.stringify(b)); assert.match(b.version, /^\d+\.\d+/);
  const i = index(hubOf()); assert.deepEqual(i.map((x) => x.k), ['project', 'project', 'service', 'service', 'service', 'talk', 'talk', 'todo', 'model']); assert.equal(i.find((x) => x.k === 'model').h, 'models/m1'); assert.ok(!/secret/.test(JSON.stringify(i)));
});

test('asking all of them: kept for a moment, and what an absent one said last', async () => {
  let now = 1000; let asked = 0; let answer = () => ({ status: 200, data: { v: 1, name: 'what it calls itself', cpuPct: 5 } }); const hub = hubOf({ config: { peers: [{ name: 'lap', url: 'https://lap', linkKey: 'x' }, { name: 'only-status', url: 'https://ro', token: 'r' }] } });
  const f = new Fleet({ hub, now: () => now, via: { call: async () => { asked++; return answer(); } } });
  const [a, b] = await Promise.all([f.all(), f.all()]); assert.equal(asked, 1, 'one question at a time'); assert.deepEqual(a.map((r) => [r.name, r.ok, r.here || false]), [['desk', true, true], ['lap', true, false]]); assert.equal(b[1].cpuPct, 5); await f.all(); assert.equal(asked, 1);
  now += 9000; answer = () => ({ code: 'peer_silent' }); const off = (await f.all())[1]; assert.deepEqual([off.ok, off.code, off.at, off.cpuPct], [false, 'silent', 1000, 5]);
  hub.peers.lap = { ok: false, code: 'silent' }; now += 9000; asked = 0; await f.all(); assert.equal(asked, 0, 'known to be off: not waited for'); hub.peers = {}; answer = () => ({ status: 404, code: '' }); assert.equal((await f.all())[1].code, 'old'); answer = () => ({ status: 200, data: { v: 1, cpuPct: 7 } }); assert.equal((await f.all())[1].cpuPct, 7, 'back again');
});

test('outages: from when to when, why, and who is worth an alert', async () => {
  let now = 1e9; let saved = null; let look = { self: true, peer: false }; let looked = 0; const mk = () => new PeerLog({ load: () => saved, save: (d) => { saved = JSON.parse(JSON.stringify(d)); }, now: () => now, look: async () => { looked++; return look; } }); const p = mk();
  const ok = [{ name: 'lab', url: 'https://lab', ok: true }]; const no = [{ name: 'lab', url: 'https://lab', ok: false, code: 'silent' }]; const step = async (r, ms = 15000) => { now += ms; await p.see(r); };
  await step(no); assert.deepEqual(p.list().open, [], 'nothing is known yet after a start'); await step(ok); const from = now; await step(no); await step(no); assert.equal(p.list().open.length, 0, 'a hiccup'); await step(no); assert.deepEqual(p.list().open, [{ name: 'lab', from, why: 'gone' }]);
  const peers = [{ name: 'lab' }]; assert.equal(p.alerts(peers)[0].bk, 'al_peer_gone'); assert.equal(p.alerts(peers, () => true).length, 0, 'a laptop comes and goes'); assert.equal(p.alerts([{ name: 'lab', watch: true }], () => true).length, 1); assert.equal(p.alerts([{ name: 'lab', watch: false }]).length, 0);
  look = { self: true, peer: true }; const n = looked; await step(no); assert.equal(looked, n, 'asked once a minute'); await step(no, 50000); assert.equal(p.list().open[0].why, 'app');
  await step(ok); assert.deepEqual(p.list(), { open: [], log: [{ name: 'lab', from, to: now, why: 'app' }] }); assert.deepEqual(mk().list().log.length, 1, 'kept on disk');
  look = { self: false }; for (let i = 0; i < 4; i++) await step(no); assert.equal(p.list().open[0].why, 'here'); assert.equal(p.alerts(peers).length, 0, 'it is this computer that is offline'); await step(ok);
  await step(no, 8 * 3600000); await step(no); assert.equal(p.list().open.length, 0, 'this computer was asleep'); for (let i = 0; i < 4; i++) await step([{ name: 'lab', url: 'https://lab', ok: false, code: 'rejected' }]); assert.equal(p.list().open.length, 0, 'it answers, only not to us'); await step(no); await step(no); await step(no); await step([]); assert.equal(p.list().open.length, 0, 'removed from the list');
});

test('one project on two computers', () => {
  const pr = (key, o = {}) => ({ id: key, name: key, key, branch: 'main', head: 'a', ahead: 0, behind: 0, dirty: 0, ...o }); const rows = (a, b) => [{ name: 'lab', here: true, ok: true, projects: a }, { name: 'lap', ok: true, projects: b }]; const st = (a, b) => sameProjects(rows([pr('x', a)], [pr('x', b)]))[0].state;
  assert.equal(st({}, {}), 'same'); assert.equal(st({ dirty: 1 }, { dirty: 2 }), 'both'); assert.equal(st({ behind: 2 }, { dirty: 1 }), 'dirty'); assert.equal(st({ ahead: 1 }, {}), 'push'); assert.equal(st({}, { behind: 3 }), 'pull'); assert.equal(st({}, { head: 'b' }), 'differ'); assert.equal(st({}, { head: 'b', branch: 'dev' }), 'same');
  const l = sameProjects(rows([pr('b'), pr('a', { dirty: 1 }), pr('lonely'), pr(null)], [pr('a'), pr('b')])); assert.deepEqual(l.map((x) => x.key), ['a', 'b']); assert.deepEqual(sameProjects(rows([pr('t'), { ...pr('t'), id: 'copy' }], [])), [], 'two copies on one computer');
});

test('what needs a hand, and finding things', () => {
  const l = needsOf([{ name: 'lab', here: true, ok: true, alerts: [{ key: 'v', level: 'warn' }, { key: 'svc-web', level: 'error' }], services: { down: [{ id: 'web' }, { id: 'db' }] }, ai: [] }, { name: 'lap', ok: true, alerts: [], services: { down: [] }, ai: [{ state: 'waiting' }, { state: 'busy' }] }, { name: 'off', ok: false, alerts: [{ key: 'x', level: 'error' }] }]);
  assert.deepEqual(l.map((x) => [x.c, x.kind]), [['lap', 'ai'], ['lab', 'alert'], ['lab', 'down'], ['lab', 'alert']], 'an alert about a service is not said twice, and an absent computer has no news');
  const idx = [{ k: 'project', n: 'LocalDeck', s: 'v1', c: '' }, { k: 'project', n: 'LocalDeck', s: 'v1', c: 'lap' }, { k: 'talk', n: 'fix localdeck', c: '' }, { k: 'page', n: '設定', w: 'settings', c: '' }]; assert.deepEqual(search(idx, 'local lap').map((x) => x.c), ['lap']); assert.equal(search(idx, 'localdeck')[2].k, 'talk'); assert.equal(search(idx, 'sett')[0].n, '設定'); assert.equal(search(idx, '設').length, 1); assert.deepEqual(search(idx, '  '), []);
});

test('updating itself: forward only, never over own changes', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-up-')); const g = (d, ...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const up = path.join(root, 'up'); const me = path.join(root, 'me'); fs.mkdirSync(up); g(up, 'init', '-q', '-b', 'main'); const put = (d, f, s) => fs.writeFileSync(path.join(d, f), s); const commit = (d, m) => { g(d, 'add', '-A'); g(d, 'commit', '-qm', m); }; put(up, 'a.js', '1\n'); put(up, 'package-lock.json', '{"version": "1"}\n'); commit(up, 'one'); execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', up, me]);
    const u = new Updater({ root: me, docker: false }); assert.deepEqual([(await u.check()).can, u.last.behind, u.last.why], [false, 0, '']); assert.equal((await u.apply()).code, 'current');
    put(up, 'a.js', '2\n'); commit(up, 'two'); put(up, 'b.js', '1\n'); commit(up, 'three'); assert.equal((await u.check()).behind, 0, 'kept for a while'); const c = await u.check({ force: true }); assert.deepEqual([c.can, c.behind, c.commits], [true, 2, ['three', 'two']]);
    put(me, 'a.js', 'mine\n'); assert.equal((await u.check({ force: true })).why, 'own-changes'); assert.equal((await u.apply()).ok, false); assert.equal(fs.readFileSync(path.join(me, 'a.js'), 'utf8'), 'mine\n'); g(me, 'checkout', '--', 'a.js');
    put(me, 'package-lock.json', '{"version": "1", "touched": true}\n'); put(me, 'notes.txt', 'keep'); const [r, twice] = await Promise.all([u.apply(), u.apply()]); assert.deepEqual([r.ok, r.n, r.packages], [true, 2, true]); assert.equal(twice.code, 'busy'); assert.equal(fs.readFileSync(path.join(me, 'a.js'), 'utf8'), '2\n'); assert.equal(fs.readFileSync(path.join(me, 'notes.txt'), 'utf8'), 'keep');
    put(me, 'c.js', '1\n'); commit(me, 'mine'); put(up, 'a.js', '3\n'); commit(up, 'four'); assert.equal((await u.check({ force: true })).why, 'diverged');
    fs.renameSync(up, `${up}x`); assert.equal((await u.check({ force: true })).why, 'offline'); assert.equal((await new Updater({ root, docker: false }).check()).why, 'no-git'); assert.equal((await new Updater({ root: me, docker: true }).check()).why, 'docker');
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  assert.equal(supervised({ platform: 'win32', ppid: 7, processes: [{ pid: 7, name: 'powershell.exe', cmd: 'powershell.exe -NoProfile -EncodedCommand AAA' }] }), true); assert.equal(supervised({ platform: 'win32', ppid: 7, processes: [{ pid: 7, name: 'cmd.exe', cmd: 'cmd' }] }), false); assert.equal(supervised({ platform: 'linux', env: { INVOCATION_ID: 'x' } }), true); assert.equal(supervised({ platform: 'darwin', ppid: 1 }), true); assert.equal(supervised({ platform: 'linux', env: {} }), false);
});

test('a computer that has only just started does not call its services stopped', () => {
  const hub = { state: { statuses: {} }, services: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }; assert.deepEqual(brief(hub).services, { up: 0, total: 0, down: [] });
  hub.state = { at: '2026-12-25T00:00:00Z', statuses: { a: { up: true } } }; assert.deepEqual(brief(hub).services, { up: 1, total: 2, down: [{ id: 'b', name: 'B' }] });
});

test('the search box tells a question from a name', () => {
  for (const q of ['為什麼 ComfyUI 這麼吃顯存', '磁碟快滿了嗎', '誰在用顯卡？', 'why is it slow', 'Which model fits?', '幫我看一下']) assert.ok(asksSomething(q), q); for (const q of ['localdeck', 'ComfyUI', '顯存排程', 'whisper-large-v3', 'is', 'how', '專案', 'island app']) assert.ok(!asksSomething(q), q);
});
