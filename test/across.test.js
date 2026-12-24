// Work that moves between computers: unfinished changes, handovers, taking
// turns on one subscription, and the AI setup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Carried, dress, isSecret, pack, projectBy, workMark } from '../src/carry.js';
import { Handoffs } from '../src/agents/handoff.js';
import { Outbox } from '../src/agents/outbox.js';
import { sameAccount } from '../src/agents/quota.js';
import { AiSetup } from '../src/ai/setup.js';

const g = (d, ...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `ld-${n}-`)); const wipe = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
const put = (d, f, s) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); }; const read = (d, f) => (fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'latin1') : null);
const BASE = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n';
function pair() { // the same project twice: here with LF, there with CRLF
  const root = tmp('carry'); const up = path.join(root, 'up'); fs.mkdirSync(up); g(up, 'init', '-q', '-b', 'main'); g(up, 'config', 'core.autocrlf', 'false'); put(up, 'a.txt', BASE); put(up, 'gone.txt', 'bye\n'); put(up, 'pic.bin', Buffer.from([0, 1, 2, 13, 10, 3])); put(up, '.gitignore', 'node_modules\n'); g(up, 'add', '-A'); g(up, 'commit', '-qm', 'start');
  for (const [n, crlf] of [['here', 'false'], ['there', 'true']]) { execFileSync('git', ['clone', '-q', '-c', `core.autocrlf=${crlf}`, up, path.join(root, n)]); g(path.join(root, n), 'remote', 'set-url', 'origin', 'https://github.com/me/app.git'); g(path.join(root, n), 'config', `url.${up.replace(/\\/g, '/')}.insteadOf`, 'https://github.com/me/app.git'); }
  const pr = (n) => ({ id: n, name: 'app', path: path.join(root, n), git: { isRepo: true, remote: 'https://github.com/me/app.git' } }); return { root, here: path.join(root, 'here'), there: path.join(root, 'there'), pr };
}

test('unfinished work: packed without keys, put in on the other side, and taken out to the byte', async () => {
  const { root, here, there, pr } = pair(); try {
    assert.equal(read(there, 'a.txt'), BASE.replace(/\n/g, '\r\n')); put(here, 'a.txt', BASE.replace('two', 'TWO')); put(here, 'src/new.js', 'export default 1;\n'); fs.rmSync(path.join(here, 'gone.txt')); put(here, 'pic.bin', Buffer.from([0, 9, 13, 10])); put(here, '.env', 'KEY=1'); put(here, 'server.pem', 'x'); put(here, '.env.example', 'KEY='); put(here, 'node_modules/x.js', 'no');
    const before = g(here, 'count-objects', '-v'); const p = await pack(here); assert.equal(p.ok, true); assert.deepEqual(p.files.map((f) => [f.path, f.kind]).sort(), [['.env.example', 'new'], ['a.txt', 'changed'], ['gone.txt', 'deleted'], ['pic.bin', 'changed'], ['src/new.js', 'new']]); assert.deepEqual(p.skipped.map((x) => [x.path, x.why]).sort(), [['.env', 'secret'], ['server.pem', 'secret']]); assert.match(p.patch, /\+TWO/); assert.match(p.patch, /b\/src\/new\.js/); assert.ok(!/KEY=1/.test(JSON.stringify(p) + p.patch)); assert.equal(g(here, 'count-objects', '-v'), before, 'nothing is added to the git folder'); assert.equal(g(here, 'diff', '--cached', '--name-only'), '', 'nor staged');
    let saved = []; const c = new Carried({ dir: root, load: () => saved, save: (l) => { saved = JSON.parse(JSON.stringify(l)); } }); const was = Object.fromEntries(['a.txt', 'gone.txt', 'pic.bin'].map((f) => [f, read(there, f)]));
    put(there, 'a.txt', read(there, 'a.txt').replace('eight', 'EIGHT')); const k = await c.check(pr('there'), p, 'lab'); assert.deepEqual([k.ok, k.n, k.merged], [true, 5, 1]); assert.equal(read(there, 'src/new.js'), null, 'looking changes nothing'); assert.deepEqual(c.list(), []);
    assert.equal((await c.take(k.id)).ok, true); assert.equal(read(there, 'a.txt'), BASE.replace('two', 'TWO').replace('eight', 'EIGHT').replace(/\n/g, '\r\n'), 'both changes, in the line endings of this side'); assert.equal(read(there, 'gone.txt'), null); assert.equal(read(there, 'src/new.js'), 'export default 1;\n'); assert.equal((await c.take(k.id)).code, 'gone', 'once'); assert.deepEqual(c.list().map((x) => [x.from, x.files, x.key]), [['lab', 5, 'github.com/me/app']]);
    const again = new Carried({ dir: root, load: () => saved, save: () => {} }); assert.equal((await again.undo(k.id)).ok, true, 'also after a restart'); assert.equal(read(there, 'a.txt'), was['a.txt'].replace('eight', 'EIGHT')); assert.equal(read(there, 'gone.txt'), was['gone.txt']); assert.equal(read(there, 'pic.bin'), was['pic.bin']); assert.equal(read(there, 'src/new.js'), null); assert.ok(!fs.existsSync(path.join(root, 'carried', k.id)));
  } finally { wipe(root); }
});

test('unfinished work: what does not fit is refused and nothing is written', async () => {
  const { root, here, there, pr } = pair(); try {
    const c = new Carried({ dir: root }); put(here, 'a.txt', BASE.replace('two', 'TWO')); put(here, 'b.txt', 'b\n'); const p = await pack(here); put(there, 'a.txt', read(there, 'a.txt').replace('two', 'zwei')); const r = await c.check(pr('there'), p); assert.deepEqual([r.ok, r.code, r.files], [false, 'conflict', ['a.txt']]); assert.equal(read(there, 'b.txt'), null); assert.deepEqual(fs.readdirSync(path.join(root, 'carried')), []); g(there, 'checkout', '--', 'a.txt');
    for (const bad of ['../x.txt', '.git/config', 'a/../../x', 'C:\\x.txt', 'C:x.txt', '\\\\pc\\x', '/x', 'a\\..\\..\\x', '.GIT/config', '.git./config', '.git::$INDEX_ALLOCATION/config', 'GIT~1/config', '.env']) assert.equal((await c.check(pr('there'), { base: p.base, files: [{ path: bad, after: 'eA==' }] })).code, 'bad', bad); assert.equal((await c.check(pr('there'), { base: 'x; rm', files: p.files })).code, 'bad'); assert.equal((await c.check(pr('there'), { base: p.base, files: [] })).code, 'nothing');
    g(here, 'commit', '-qam', 'only here'); put(here, 'a.txt', 'x\n'); assert.equal((await c.check(pr('there'), await pack(here))).code, 'no-base', 'a commit nobody pushed');
    assert.equal((await pack(root)).code, 'no-git'); assert.equal(projectBy([pr('here')], 'github.com/me/app').id, 'here'); assert.equal(projectBy([pr('here')], ''), null);
  } finally { wipe(root); }
});

test('unfinished work: the same changes look the same from outside, whatever the line endings', async () => {
  const { root, here, there } = pair(); try {
    put(here, 'a.txt', BASE.replace('two', 'TWO')); put(here, 'n.txt', 'n\n'); put(there, 'a.txt', BASE.replace('two', 'TWO').replace(/\n/g, '\r\n')); assert.notEqual(await workMark(here), await workMark(there)); put(there, 'n.txt', 'n\r\n'); assert.equal(await workMark(here), await workMark(there)); put(there, 'n.txt', 'm\r\n'); assert.notEqual(await workMark(here), await workMark(there));
  } finally { wipe(root); }
  assert.equal(dress(Buffer.from('a\r\nb\n'), Buffer.from('x\ny')).toString(), 'a\nb\n'); assert.equal(dress(Buffer.from('a\nb'), Buffer.from('x\r\ny')).toString(), 'a\r\nb'); const bin = Buffer.from([0, 13, 10]); assert.equal(dress(bin, Buffer.from('x\n')), bin);
  for (const f of ['.env', 'a/.env.local', 'id_rsa', 'k/server.key', 'client_secret_1.json', 'credentials.json', '.npmrc']) assert.ok(isSecret(f), f); for (const f of ['.env.example', 'src/env.js', 'keys.md', 'package.json', 'secretary.txt']) assert.ok(!isSecret(f), f);
});

test('handing a conversation over: asked in a copy that can only read', async () => {
  let got = null; let end; const now = 1000; const mk = (o = {}) => new Handoffs({ target: ({ key }) => (key === 'k' ? { ai: 'claude', cwd: '/p', title: 'Talk', project: 'app' } : key === 'c' ? { ai: 'codex', cwd: '/p' } : null), find: () => ({ file: 'claude', pre: [] }), quota: { verdict: () => ({ state: 'ok' }) }, dir: '/tmp', now: () => now, askImpl: (q) => { got = q; return { promise: new Promise((r) => { end = r; }), stop: () => end({ state: 'stopped' }) }; }, ...o });
  const h = mk(); assert.equal(h.start({ key: 'x' }).code, 'gone'); assert.equal(h.start({ key: 'c' }).code, 'only-claude'); const r = h.start({ key: 'k', lang: 'zh-TW' }); assert.equal(r.ok, true); assert.deepEqual([got.mode, got.carry, got.cwd], ['look', { resume: 'k', fork: true, can: 'look' }, '/p']); assert.match(got.prompt, /交接/); assert.equal(h.start({ key: 'k' }).code, 'busy'); assert.equal(h.get(r.id).state, 'writing'); end({ state: 'done', answer: ' All done but the tests. ' }); await new Promise((ok) => setImmediate(ok)); assert.deepEqual([h.get(r.id).state, h.get(r.id).text, h.get(r.id).project], ['done', 'All done but the tests.', 'app']);
  const f = h.start({ key: 'k' }); end({ state: 'failed', error: 'no' }); await new Promise((ok) => setImmediate(ok)); assert.deepEqual([h.get(f.id).state, h.get(f.id).error], ['failed', 'no']); assert.equal(mk({ quota: { verdict: () => ({ state: 'wait', why: 'refused' }) } }).start({ key: 'k' }).code, 'no-room'); assert.equal(h.get('nope').ok, false);
});

test('one subscription, two computers: the older wish goes first, one at a time', async () => {
  const W = [{ id: '5h', used: 10, resetsAt: 1e12 }, { id: 'week', used: 5, resetsAt: 2e12 }]; assert.equal(sameAccount(W, [{ id: '5h', resetsAt: 1e12 + 60000 }]), true); assert.equal(sameAccount(W, [{ id: '5h', resetsAt: 1e12 + 3600000 }]), false); assert.equal(sameAccount(W, []), false); assert.equal(sameAccount(null, W), false);
  const dirs = [tmp('turn'), tmp('turn')]; let now = 1e6; const sent = []; const box = {}; let link = true; const mk = (n, i, other) => new Outbox({ stateDir: dirs[i], workDir: dirs[i], toolbox: { find: () => ({ file: 'x', pre: [] }) }, book: { raw: () => null }, quota: { verdict: () => ({ state: 'ok' }), check: async () => ({ state: 'ok' }), free() {} }, exists: () => true, now: () => now, logger: { warn() {} }, askImpl: (q) => { sent.push(`${n}: ${q.prompt}`); let done; const promise = new Promise((r) => { done = r; }); box[n].finish = () => done({ state: 'done', answer: 'ok' }); return { promise, stop() {} }; }, turn: async (q) => (link ? box[other].grant({ ...q, who: n }) : { go: true }) });
  try {
    box.a = mk('a', 0, 'b'); box.b = mk('b', 1, 'a'); const target = { key: null, cwd: '/p', title: 'app', project: 'app' }; box.b.add({ text: 'first', target }); now += 1000; box.a.add({ text: 'second', target }); now += 1000; box.a.add({ text: 'third', target });
    await box.a.tick(); assert.deepEqual(sent, []); assert.equal(box.a.list()[0].why, 'other', 'an older one waits over there'); await box.b.tick(); assert.deepEqual(sent, ['b: first']); now += 16000; await box.a.tick(); assert.deepEqual(sent, ['b: first'], 'not while that one is under way');
    box.b.finish(); await new Promise((r) => setTimeout(r, 20)); now += 31000; await Promise.all([box.a.tick(), box.b.tick()]); assert.deepEqual(sent, ['b: first', 'a: second']); box.b.add({ text: 'late', target }); now += 16000; await box.b.tick(); assert.equal(sent.length, 2); link = false; now += 16000; box.b.given = null; await box.b.tick(); assert.equal(sent.at(-1), 'b: late', 'on its own when the other one is gone');
  } finally { box.a.finish?.(); box.b.finish?.(); await new Promise((r) => setTimeout(r, 20)); dirs.forEach(wipe); }
});

test('the AI setup: names to compare, instructions and skills to bring over', () => {
  const home = tmp('setup'); const other = tmp('setup'); try {
    const c = (h, f, s) => put(h, `.claude/${f}`, s); c(home, 'CLAUDE.md', '# Mine\r\nSpeak plainly.\r\n'); c(home, 'skills/tidy/SKILL.md', 'tidy up'); c(home, 'skills/tidy/run.sh', 'echo hi'); c(home, 'skills/tidy/.env', 'KEY=1'); c(home, 'skills/empty/readme.txt', 'x'); c(home, 'agents/reviewer.md', 'x'); c(home, 'commands/ship.md', 'x'); put(home, '.claude.json', JSON.stringify({ mcpServers: { deck: { env: { TOKEN: 'SECRET' } } } })); fs.mkdirSync(path.join(other, '.claude'));
    const a = new AiSetup({ home }); const b = new AiSetup({ home: other, now: () => new Date('2026-01-02T03:04:05Z') }); const l = a.look([{ id: 'claude' }]); assert.deepEqual([l.claude.skills, l.claude.agents, l.claude.commands, l.claude.memoLines], [['tidy'], ['reviewer'], ['ship'], 2]); assert.deepEqual(l.tools.find((x) => x.id === 'claude-code').mcp, ['deck']); assert.ok(!/SECRET|KEY=1/.test(JSON.stringify(l)));
    const m = a.memo(); assert.equal(b.putMemo({ text: m.text, over: 'something' }).code, 'changed'); assert.deepEqual(b.putMemo({ text: m.text, over: null }), { ok: true, kept: '' }); assert.equal(b.memo().mark, m.mark, 'the same, whatever the line endings'); const r = b.putMemo({ text: '# New', over: m.mark }); assert.equal(r.kept, 'CLAUDE.md.20260102T030405Z.bak'); assert.match(read(other, `.claude/${r.kept}`), /Speak plainly/); assert.equal(b.putMemo({ text: ' ' }).code, 'nothing');
    const s = a.skill('tidy'); assert.deepEqual([s.files.map((f) => f.path).sort(), s.skipped], [['SKILL.md', 'run.sh'], ['.env']]); assert.equal(a.skill('../..').code, 'gone'); assert.equal(a.skill('empty').code, 'gone'); assert.deepEqual(b.putSkill(s), { ok: true, n: 2 }); assert.equal(read(other, '.claude/skills/tidy/run.sh'), 'echo hi'); assert.equal(b.putSkill(s).code, 'exists', 'never over one that is there');
    for (const files of [[{ path: '../../x', data: '' }], [{ path: 'a.txt', data: 'eA==' }], [{ path: path.resolve('/x'), data: '' }], []]) assert.equal(b.putSkill({ name: 'bad', files }).code, 'bad'); assert.equal(b.putSkill({ name: '../x', files: s.files }).code, 'bad'); assert.ok(!fs.existsSync(path.join(other, '.claude/skills/bad'))); assert.equal(new AiSetup({ home: path.join(other, 'none') }).putSkill(s).code, 'no-claude');
  } finally { wipe(home); wipe(other); }
});
