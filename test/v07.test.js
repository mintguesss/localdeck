// 0.7: signing in another device with a pairing code or QR code, clearer
// sign-in errors, alerts in the page's language, and a published repofolio site
// as a fresher source than an old local scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PairBook, cleanCode, reachableUrl, TTL_MS, MAX_WRONG } from '../src/server/pair.js';
import { createServer } from '../src/server/http.js';
import { DEFAULTS, loadConfig, merge } from '../src/config.js';
import { groupModels, roleOf, traceUse } from '../src/ai/model-use.js';
import { Hub, dropMisreads } from '../src/hub.js';
import { TodoBook, gitDetail, github, opener, pull, push, weekly } from '../src/workbench.js';
import { shortModel, story } from '../web/story.js';
import { diskParts } from '../src/computer/disk.js';
import { mergeSite, siteRows } from '../src/repofolio.js';
import { evaluate } from '../src/alerts.js';
import { qrMatrix, qrSvg } from '../web/qr.js';

test('pairing: one device, a few minutes, one code at a time', () => {
  let now = 1000; const b = new PairBook({ now: () => now });
  assert.equal(b.claim({ code: '' }), false); assert.equal(b.claim({}), false);
  const p = b.create(); assert.match(p.code, /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/); assert.ok(p.key.length >= 24);
  assert.deepEqual(b.status(p.id), { state: 'waiting' }); assert.deepEqual(b.status('nope'), { state: 'gone' });
  assert.equal(b.claim({ code: ` ${p.code.toLowerCase()} ` }), true); assert.equal(b.status(p.id).state, 'used');
  assert.equal(b.claim({ code: p.code }), false, 'works once'); assert.equal(b.claim({ key: p.key }), false, 'the link too');
  const q = b.create(); assert.equal(b.claim({ key: q.key }), true);
  const old = b.create(); const cur = b.create(); assert.equal(b.claim({ code: old.code }), false, 'a new code replaces the old one'); assert.equal(b.claim({ code: cur.code }), true);
  const late = b.create(); now += TTL_MS; assert.equal(b.status(late.id).state, 'expired'); assert.equal(b.claim({ code: late.code }), false);
  const guess = b.create(); for (let i = 0; i < MAX_WRONG; i++) assert.equal(b.claim({ code: 'AAAAAAA1' }), false); assert.equal(b.claim({ code: guess.code }), false, 'too many guesses end it');
  const gone = b.create(); b.cancel('other'); assert.equal(b.live, true); b.cancel(gone.id); assert.equal(b.claim({ code: gone.code }), false);
  assert.equal(cleanCode('ａｂｃd－2345'), 'ABCD2345'); assert.equal(cleanCode(null), '');
});

test('pairing: the address another device can open', () => {
  const serve = [{ httpsPort: 443, host: 'a.ts.net', proxy: 'http://localhost:8000' }, { httpsPort: 8800, host: 'a.ts.net', proxy: 'http://127.0.0.1:8800' }];
  assert.equal(reachableUrl({ host: 'localhost:8800', serve, port: 8800 }), 'https://a.ts.net:8800');
  assert.equal(reachableUrl({ host: '127.0.0.1:8000', serve, port: 8000 }), 'https://a.ts.net');
  assert.equal(reachableUrl({ host: '[::1]:8800', serve: [], port: 8800 }), null);
  assert.equal(reachableUrl({ host: 'a.ts.net:8800', secure: true, serve, port: 8800 }), 'https://a.ts.net:8800');
});

test('sign-in API: pairing, limits, and errors that say what went wrong', async () => {
  const log = []; const hub = { on() {}, audit: (e) => log.push(e), services: [], state: { statuses: {}, tailscale: { serve: [] } } };
  const config = merge(DEFAULTS, { auth: { token: 'LOGIN-TOKEN', readToken: 'READ-TOKEN' } });
  const server = createServer({ hub, config, logger: { warn() {}, error() {}, log() {} } }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, headers = {}) => { const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-localdeck': '1', ...headers }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json(), cookie: r.headers.get('set-cookie') }; };
  const A = { authorization: 'Bearer LOGIN-TOKEN' };
  try {
    // only a full sign-in can make a code
    for (const h of [{}, { authorization: 'Bearer READ-TOKEN' }]) assert.equal((await call('POST', '/api/pair', {}, h)).s, 401);
    assert.equal((await call('POST', '/api/pair', {}, { ...A, 'x-localdeck': '' })).s, 403);
    const p = (await call('POST', '/api/pair', {}, A)).j; assert.equal(p.url, null);
    assert.equal((await call('GET', `/api/pair/${p.id}`)).s, 401); assert.equal((await call('GET', `/api/pair/${p.id}`, null, A)).j.state, 'waiting');
    const ok = await call('POST', '/api/pair/claim', { code: p.code }, { 'tailscale-user-login': 'x' }); assert.equal(ok.s, 200); assert.match(ok.cookie, /HttpOnly; SameSite=Strict.*; Secure/);
    assert.equal((await call('GET', '/api/config', null, { cookie: ok.cookie.split(';')[0] })).s, 200, 'the cookie signs in');
    assert.equal((await call('GET', `/api/pair/${p.id}`, null, A)).j.state, 'used');
    assert.equal((await call('POST', '/api/pair/claim', { code: p.code })).j.code, 'pair_wrong');
    const c = (await call('POST', '/api/pair', {}, A)).j; await call('DELETE', `/api/pair/${c.id}`, null, A); assert.equal((await call('POST', '/api/pair/claim', { key: c.key })).s, 401);
    // sign-in errors
    assert.equal((await call('POST', '/api/login', { token: 'nope' })).j.code, 'login_wrong');
    assert.equal((await call('POST', '/api/login', { token: 'READ-TOKEN' })).j.code, 'login_read_token');
    assert.ok(log.some((e) => e.message.startsWith('wrong token (4 characters)'))); assert.ok(!/nope|READ-TOKEN|LOGIN-TOKEN/.test(JSON.stringify(log)), 'never logs what was typed'); assert.ok(!JSON.stringify(log).includes(p.code));
    // wrong codes and wrong tokens share one limit: that was four, the fifth locks
    await call('POST', '/api/pair/claim', { code: 'x' }); assert.equal((await call('POST', '/api/login', { token: 'LOGIN-TOKEN' })).j.code, 'login_locked');
    const again = (await call('POST', '/api/pair', {}, A)).j; assert.equal((await call('POST', '/api/pair/claim', { code: again.code })).s, 429);
    assert.equal((await call('POST', '/api/pair/claim', { code: again.code }, { 'x-forwarded-for': '100.64.0.9' })).s, 200, 'another address is not locked');
  } finally { server.closeAllConnections?.(); server.close(); }
});

test('QR code: same result as a reference encoder', () => {
  const hash = (s) => crypto.createHash('sha256').update(qrMatrix(s).map((r) => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);
  // checked cell by cell against qrcode-terminal for versions 1-10 and all eight masks when this was written
  assert.equal(hash('https://deck.example.ts.net:8800/#pair=abcdefghijklmnopqrstuvwx'), 'fa1c7c999019b0e4');
  assert.equal(qrMatrix('x').length, 21); assert.equal(qrMatrix('x'.repeat(213)).length, 57); assert.throws(() => qrMatrix('x'.repeat(214)), /too long/);
  assert.match(qrSvg('x', { label: '<b>' }), /aria-label="&lt;b&gt;"/);
});

test('alerts: every key the server sends exists in the page strings', () => {
  const root = path.resolve(import.meta.dirname, '..'); const i18n = fs.readFileSync(path.join(root, 'web', 'i18n.js'), 'utf8'); const keys = new Set();
  for (const f of ['src/alerts.js', 'src/computer/index.js', 'src/hub.js']) for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/'(al_\w+)'/g)) keys.add(m[1]);
  assert.ok(keys.size >= 17, String(keys.size)); for (const k of [...keys, 'login_wrong', 'login_read_token', 'login_locked', 'pair_wrong']) assert.equal(i18n.split(`  ${k}: `).length, 3, k);
  const [a] = evaluate({ statuses: { s: { up: false, ports: [{ port: 80, up: false }] } }, services: [{ id: 's', name: 'S' }] }); assert.deepEqual([a.tk, a.bk, a.v], ['al_down', 'al_down_port', { x: 'S', p: '80' }]);
});

test('repofolio: a newer published site wins, an old scan loses its findings', () => {
  const now = Date.parse('2026-12-22T12:00:00Z'); const repo = { fullName: 'O/r', status: 'active', stars: 1, release: 'v1', deployments: [{ name: 'd' }], health: [{ message: 'no license' }] };
  const inv = { source: 'out/inventory.json', generatedAt: '2026-11-21T00:00:00Z', repos: [repo, { ...repo, fullName: 'o/private' }] };
  const site = { generatedAt: '2026-12-22T11:00:00Z', repos: [{ fullName: 'o/R', status: 'done', stars: 2 }, { fullName: 'o/new', status: 'active', stars: 0 }] };
  const m = mergeSite(inv, site, { now }); assert.equal(m.generatedAt, site.generatedAt); assert.deepEqual(m.repos.map((r) => [r.fullName, r.status]), [['o/R', 'done'], ['o/private', 'active'], ['o/new', 'active']]); assert.deepEqual(m.repos[0].health, []);
  const fresh = { ...inv, generatedAt: '2026-12-22T11:30:00Z' }; assert.equal(mergeSite(fresh, site, { now }).repos[0].status, 'active'); assert.equal(mergeSite(fresh, null, { now }).repos[0].health.length, 1);
  assert.equal(mergeSite(null, null), null); assert.equal(mergeSite(null, site, { now }).repos.length, 2);
});

// ---------- who uses what ----------
test('models: files become models, with what they do and which program uses them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-use-')); const put = (f, text = '') => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
  put('shop/lib/cut.js', "load('BiRefNet_lite-ONNX')"); put('shop/scripts/try-owl.mjs', "'owlv2-base'"); put('shop/node_modules/x/i.js', 'flux2-klein-4b'); put('shop/.env', 'MODEL=flux2-klein-4b'); put('notes/app.py', 'm = "Qwen3:8b"; # punctuation'); put('notes/README.md', 'flux2-klein-4b');
  const root = path.join(dir, 'shop', 'models'); const file = (p, bytes = 10) => ({ id: `file:${p}`, source: 'file', name: path.basename(p), root: 'shop', path: path.join(root, p), bytes });
  const items = [file('onnx-community/BiRefNet_lite-ONNX/onnx/model.onnx'), file('onnx-community/BiRefNet_lite-ONNX/onnx/model_fp16.onnx'), file('Xenova/owlv2-base/onnx/model_quantized.onnx'), file('flux2-klein-4b/transformer/diffusion_pytorch_model.safetensors'), file('flux2-klein-4b/text_encoder/model-00001-of-00002.safetensors'), file('checkpoints/sdxl-turbo.safetensors'), file('punctuation/model.onnx'), { id: 'ollama:qwen3:8b', source: 'ollama', name: 'qwen3:8b', bytes: 5 }, { id: 'ollama:gemma3:12b', source: 'ollama', name: 'gemma3:12b', bytes: 5 }];
  const g = groupModels(items, [{ dir: root, label: 'shop' }]); const by = new Map(items.map((x) => [x.id, x])); const at = (n) => g.find((x) => x.name === n);
  assert.deepEqual(g.map((x) => [x.name, x.ids.length, x.role]).sort(), [['BiRefNet_lite-ONNX', 2, 'background'], ['flux2-klein-4b', 2, 'image'], ['gemma3:12b', 1, 'chat'], ['owlv2-base', 1, 'detect'], ['punctuation', 1, 'punctuation'], ['qwen3:8b', 1, 'chat'], ['sdxl-turbo', 1, 'image']]);
  await traceUse(g, { projects: ['shop', 'notes'].map((n) => ({ name: n, path: path.join(dir, n) })), calls: [{ model: 'gemma3:12b', project: 'bot', at: '2026-12-01' }], assistant: 'qwen3:8b', pathOf: (x) => by.get(x.ids[0])?.path });
  assert.deepEqual(at('BiRefNet_lite-ONNX').uses, [{ project: 'shop', how: 'code', files: ['lib/cut.js'], more: 0 }]); assert.equal(at('owlv2-base').uses[0].how, 'scripts');
  assert.deepEqual(at('flux2-klein-4b').uses.map((u) => [u.project, u.how]), [['shop', 'folder']], 'not from node_modules, .env or docs'); assert.deepEqual(at('punctuation').uses.map((u) => u.project), ['shop'], 'a plain word elsewhere is no evidence');
  assert.deepEqual(at('qwen3:8b').uses.map((u) => [u.project, u.how]), [['localdeck', 'assistant'], ['notes', 'code']]); assert.deepEqual(at('gemma3:12b').uses.map((u) => [u.project, u.how]), [['bot', 'calls']]);
  for (const [n, r] of [['openai/whisper-large-v3', 'speech'], ['qwen3-vl:4b', 'caption'], ['nomic-embed-text', 'embed'], ['segformer_b2_clothes', 'segment'], ['marqo-fashionSigLIP', 'match'], ['mystery', null]]) assert.equal(roleOf(n), r, n);
  fs.rmSync(dir, { recursive: true });
});

test('drives: a few parts that say what fills them', () => {
  const G = 1073741824; const n = (p, gb) => [p, gb * G, 1, 1]; const scan = { root: 'D:\\', total: 100 * G, nodes: [n('D:\\', 100), n('D:\\Steam', 70), n('D:\\Steam\\steamapps', 69), n('D:\\Steam\\steamapps\\common', 68), n('D:\\Steam\\steamapps\\common\\Game A', 40), n('D:\\Steam\\steamapps\\common\\Game B', 28), n('D:\\project', 20), n('D:\\small', 2)], big: [] };
  const parts = diskParts(scan); assert.deepEqual(parts.slice(0, 3).map((p) => [p.name, p.gb]), [['Game A', 40], ['Game B', 28], ['project', 20]]); assert.ok(parts.reduce((a, p) => a + p.gb, 0) <= 100); assert.deepEqual(diskParts({ root: 'E:\\', total: 0, nodes: [], big: [] }), []);
});

test('projects: moving one to another group is saved, and can go back to automatic', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-grp-')); const file = path.join(dir, 'config.json'); fs.writeFileSync(file, JSON.stringify({ auth: { token: 't' } })); const config = loadConfig(file, {}); const pr = path.join(dir, 'app');
  const hub = { on() {}, audit() {}, services: [], projects: [{ id: 'app', name: 'app', path: pr }], state: { statuses: {} } }; const server = createServer({ hub, config, logger: { warn() {}, error() {}, log() {} } }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const post = async (body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/projects/group`, { method: 'POST', headers: { authorization: 'Bearer t', 'x-localdeck': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json() }; };
  try {
    assert.deepEqual((await post({ path: pr, group: 'done' })).j.groups, { [pr]: 'done' }); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).projectGroups[pr], 'done');
    assert.deepEqual((await post({ path: pr, group: 'none' })).j.groups, { [pr]: 'none' }, 'not sorted is a choice too: it stays, however recent the project is'); assert.equal((await post({ path: pr, group: 'nope' })).s, 400); assert.equal((await post({ path: path.join(dir, 'other'), group: 'done' })).s, 404); assert.deepEqual((await post({ path: pr, group: '' })).j.groups, {});
  } finally { server.closeAllConnections?.(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- a place to work from ----------
const sh = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } }).toString();
test('projects: unfinished files, waiting commits, push and pull on a real repository', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-git-')); const hub = path.join(dir, 'hub.git'); const a = path.join(dir, 'a'); const b = path.join(dir, 'b');
  sh(dir, 'init', '-q', '--bare', '-b', 'main', hub); sh(dir, 'clone', '-q', hub, a); sh(a, 'checkout', '-q', '-b', 'main'); fs.writeFileSync(path.join(a, 'one.txt'), '1'); sh(a, 'add', '.'); sh(a, 'commit', '-qm', 'first'); sh(a, 'push', '-q', '-u', 'origin', 'main'); sh(dir, 'clone', '-q', hub, b);
  assert.deepEqual(await push(a), { ok: true, message: 'nothing to push', n: 0 });
  fs.writeFileSync(path.join(a, 'one.txt'), '2'); sh(a, 'commit', '-qam', 'second: with a\ttab'); fs.writeFileSync(path.join(a, 'new file.txt'), 'x'); fs.writeFileSync(path.join(a, 'one.txt'), '3');
  const d = await gitDetail(a); assert.deepEqual(d.files, [{ path: 'one.txt', kind: 'changed' }, { path: 'new file.txt', kind: 'new' }]); assert.deepEqual(d.commits.map((c) => [c.subject, c.waiting]), [['second: with a\ttab', true], ['first', false]]); assert.equal((await weekly(a)).at(-1), 2);
  assert.equal((await push(a)).n, 1); assert.equal((await gitDetail(a)).commits[0].waiting, false); assert.equal(fs.readFileSync(path.join(a, 'one.txt'), 'utf8'), '3', 'unfinished work stays');
  assert.match((await pull(b)).message, /→/); assert.equal((await pull(b)).message, 'already up to date');
  // both sides moved: a dashboard must not merge or force
  fs.writeFileSync(path.join(b, 'b.txt'), 'b'); sh(b, 'add', '.'); sh(b, 'commit', '-qm', 'from b'); assert.equal((await push(b)).ok, true); sh(a, 'commit', '-qam', 'from a'); assert.equal((await push(a)).ok, false); assert.equal((await pull(a)).ok, false); assert.match(sh(a, 'log', '-1', '--format=%s'), /from a/);
  assert.deepEqual(await gitDetail(dir), { isRepo: false, commits: [], files: [], more: 0 }); sh(a, 'checkout', '-q', '-b', 'side'); assert.match((await push(a)).message, /no remote branch/);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('to-dos: add, tick, reorder, forget finished ones after a month', () => {
  let saved; const b = new TodoBook({ save: (d) => { saved = structuredClone(d); } }); const p = '/x/App'; const now = new Date('2026-12-01');
  assert.equal(b.change(p, { op: 'add', text: '  ' }).ok, false); b.change(p, { op: 'add', text: ' write  docs\n' }, now); const [x, y] = b.change(p, { op: 'add', text: 'ship' }, now).todos; assert.equal(x.text, 'write docs');
  assert.ok(b.change(p, { op: 'done', id: x.id }, now).todos[0].doneAt); assert.equal(b.change(p, { op: 'done', id: x.id }, now).todos[0].doneAt, undefined, 'and back'); assert.equal(b.change(p, { op: 'first', id: y.id }, now).todos[0].text, 'ship');
  b.change(p, { op: 'done', id: x.id }, now); assert.equal(b.change(p, { op: 'edit', id: y.id, text: 'ship it' }, new Date('2027-01-15')).todos.length, 1); assert.equal(b.change(p, { op: 'nope', id: y.id }).ok, false); assert.equal(b.change(p, { op: 'remove', id: 'gone' }).ok, false);
  b.change(p, { op: 'remove', id: y.id }); assert.deepEqual(saved, {}); assert.deepEqual(b.all([{ id: 'app', path: p }]), {});
});

test('projects API: actions need a sign-in, windows only open on the computer itself', async () => {
  const did = []; const hub = { on() {}, audit: (e) => did.push(e), services: [], projects: [{ id: 'app', name: 'App', path: '/nowhere/app', git: { isRepo: false } }], state: { statuses: {} }, todos: new TodoBook() }; const server = createServer({ hub, config: merge(DEFAULTS, { auth: { token: 't' } }), logger: { warn() {}, error() {}, log() {} } }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (p, body, headers = { authorization: 'Bearer t' }) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-localdeck': '1', 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json() }; };
  try {
    for (const [p, b] of [['/api/projects/todos'], ['/api/projects/detail?id=app'], ['/api/projects/todo', { id: 'app', op: 'add', text: 'x' }], ['/api/projects/do', { id: 'app', what: 'push' }]]) assert.equal((await call(p, b, {})).s, 401, p);
    assert.equal((await call('/api/projects/do', { id: 'app', what: 'terminal' }, { authorization: 'Bearer t', 'x-forwarded-for': '100.64.0.1' })).s, 403); assert.equal((await call('/api/projects/do', { id: 'app', what: 'push' })).s, 400); assert.equal((await call('/api/projects/do', { id: 'app', what: 'reset --hard' })).s, 400); assert.equal((await call('/api/projects/do', { id: 'zz', what: 'push' })).s, 404);
    const t = (await call('/api/projects/todo', { id: 'app', op: 'add', text: 'x' })).j.todos[0]; assert.equal((await call('/api/projects/todos')).j.todos.app[0].id, t.id); assert.equal((await call('/api/projects/todo', { id: 'app', op: 'remove', item: t.id })).j.todos.length, 0); assert.equal(did.length, 0);
  } finally { server.closeAllConnections?.(); server.close(); }
  assert.deepEqual(opener('folder', 'D:\\a & b', 'win32'), ['explorer.exe', ['D:\\a & b']]); assert.equal(opener('rm', '/x'), null);
});

test('GitHub numbers come from gh, or not at all', async () => {
  let n = 0; const exec = async () => { n++; return { stdout: JSON.stringify({ data: { repository: { issues: { totalCount: 2 }, pullRequests: { totalCount: 1 }, defaultBranchRef: { target: { statusCheckRollup: { state: 'FAILURE' } } } } } }) }; };
  assert.deepEqual(await github('o/r', { exec }), { issues: 2, prs: 1, checks: 'failure' }); await github('o/r', { exec }); assert.equal(n, 1, 'cached'); assert.equal(await github('o/none', { exec: async () => ({ stdout: '' }) }), null); assert.equal(await github('../x', { exec }), null);
});

test('history: waiting and getting VRAM is one line, repeats are counted', () => {
  const at = (s) => new Date(Date.parse('2026-12-22T12:00:00Z') + s * 1000).toISOString(); const L = (s, client, decision, mb = 8000) => ({ at: at(s), actor: 'local-client', action: 'lease', client, decision, mb });
  const s = story([L(0, 'a', 'wait'), L(4, 'a', 'wait'), L(8, 'a', 'grant', 7000), L(10, 'b', 'wait'), L(300, 'a', 'grant', 7200), { at: at(9000), actor: 'ui', action: 'settings', keys: ['ui'] }, { at: at(9010), actor: 'ui', action: 'settings', keys: ['ui'] }]);
  assert.deepEqual(s.map((x) => [x.type, x.who, x.got, x.n]), [['settings', undefined, undefined, 2], ['lease', 'a', true, 2], ['lease', 'b', false, 1]]); assert.equal(s[1].mb, 7200);
  assert.deepEqual(['claude-haiku-5-5', 'claude-haiku-4-5-20251001', 'claude-opus-5', 'gpt-5-mini'].map(shortModel), ['Haiku 5.5', 'Haiku 4.5', 'Opus 5', 'GPT-5 Mini']);
});

test('services: one bad reading is not a crash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-fell-')); const file = path.join(dir, 'config.json'); fs.writeFileSync(file, JSON.stringify({ auth: { token: 't' }, services: [{ id: 'a', name: 'A', startup: { type: 'none' } }] })); const hub = new Hub(loadConfig(file, {}), { logger: { warn() {}, error() {}, log() {} } }); hub.notify = () => {};
  const look = (up) => { const st = { a: { up } }; hub.watchdog(st, new Date()); hub.prevStatuses = st; return hub.crashes.a?.length || 0; }; look(true); assert.equal(look(false), 0); assert.equal(look(true), 0); assert.equal(look(false), 0); assert.equal(look(false), 1); assert.equal(look(false), 1);
  assert.deepEqual(dropMisreads({ a: [{ at: '1' }, { at: '2' }], b: [{ at: '1' }], c: [{ at: '1' }], d: [{ at: '1' }] }), { a: [{ at: '2' }], b: [], c: [], d: [] }); fs.rmSync(dir, { recursive: true, force: true });
});

test('models: settings and logs count when the code only has a variable', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-ev-')); const put = (f, x) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, x); }; put('app/data/run.log', 'ASR: models/breeze-asr-25'); put('app/data/bench.json', '{"m":"Qwen3-8B-Q4"}'); put('app/scripts/get.py', 'breeze-asr-25'); put('app/data/deep/x.json', 'other-model-7b');
  const g = groupModels(['breeze-asr-25', 'Qwen3-8B-Q4', 'other-model-7b'].map((n) => ({ id: n, source: 'ollama', name: n, bytes: 1 }))); await traceUse(g, { projects: [{ name: 'app', path: path.join(dir, 'app') }] });
  assert.deepEqual(Object.fromEntries(g.map((x) => [x.name, x.uses.map((u) => `${u.how}:${u.files}`).join()])), { 'breeze-asr-25': 'log:data/run.log', 'Qwen3-8B-Q4': 'settings:data/bench.json', 'other-model-7b': '' }); fs.rmSync(dir, { recursive: true });
});

test('repofolio: what the site publishes: on it or not, the public text, and whether the website answers', () => {
  const j = { generatedAt: '2026-12-26T17:00:00Z', projects: [
    { id: 'o-app', name: 'app', repo: 'o/app', summary: 'An app', status: 'active', stars: 2, release: 'v2', brief: { about: 'What visitors read' }, deployments: [{ name: 'production', url: 'https://app.example', ok: true, status: 200 }, { name: 'bad', url: 'javascript:alert(1)', ok: true }] },
    { id: 'o-down', name: 'down', repo: 'o/down', deployments: [{ name: 'pages', url: 'https://down.example/x', ok: false, status: 404 }] }, { id: 'o-old', name: 'old', repo: 'o/old', deployments: [], links: [{ label: 'live', url: 'https://old.example' }, { label: 'live', url: 'data:text/html,x' }] }, { name: 'no repo' } ] };
  const s = siteRows(j, 'https://o.github.io/hub/'); assert.equal(s.repos.length, 3); const [app, down, old] = s.repos; assert.deepEqual([app.on, app.about, app.release, app.page], [true, 'What visitors read', 'v2', 'https://o.github.io/hub/#/p/o-app']); assert.deepEqual(app.deployments, [{ name: 'production', url: 'https://app.example', ok: true, status: 200 }], 'only web addresses'); assert.deepEqual([down.deployments[0].ok, down.deployments[0].status], [false, 404]); assert.deepEqual(old.deployments, [{ name: 'live', url: 'https://old.example', ok: null, status: null }]);
  assert.equal(siteRows(j, 'javascript:x').url, ''); assert.equal(siteRows({ generatedAt: 'x' }, 'https://o.github.io/').repos.length, 0);
  const now = Date.parse('2026-12-26T18:00:00Z'); const inv = (generatedAt) => ({ source: 'out/inventory.json', generatedAt, repos: [{ fullName: 'O/app', status: 'done', deployments: [{ name: 'scan', url: 'https://scan.example', ok: true }], health: [{ message: 'no license' }] }, { fullName: 'o/private', status: 'active', deployments: [], health: [] }] });
  const by = (m) => Object.fromEntries(m.repos.map((r) => [r.fullName.toLowerCase(), r])); const older = mergeSite(inv('2026-11-20T00:00:00Z'), s, { now }); assert.deepEqual([older.site, by(older)['o/app'].deployments[0].url, by(older)['o/app'].on, by(older)['o/private'].on], ['https://o.github.io/hub/', 'https://app.example', true, undefined], 'an old scan does not hide what the site knows');
  const newer = by(mergeSite(inv('2026-12-26T17:30:00Z'), s, { now })); assert.deepEqual([newer['o/app'].status, newer['o/app'].deployments[0].url, newer['o/app'].on, newer['o/app'].about, newer['o/app'].health.length], ['done', 'https://scan.example', true, 'What visitors read', 1]);
});

test('repofolio: one failed look keeps what was known; another address does not', async () => {
  const { Hub } = await import('../src/hub.js'); let up = true; const real = globalThis.fetch; globalThis.fetch = async () => (up ? { ok: true, json: async () => ({ generatedAt: new Date().toISOString(), projects: [{ id: 'a', name: 'a', repo: 'o/a' }] }) } : { ok: false, status: 503 });
  const h = { config: { repofolio: { site: 'https://o.github.io/hub' } }, projects: [{ id: 'a', path: path.join(os.tmpdir(), 'ld-nowhere'), git: { remote: 'git@github.com:O/a.git' } }], logger: { warn() {} } }; const go = () => Hub.prototype.refreshRepofolio.call(h);
  try { await go(); assert.equal(h.repofolioByProject.a.on, true); up = false; await go(); assert.equal(h.repofolioByProject.a?.on, true); assert.equal(h.repofolio.site, 'https://o.github.io/hub/'); h.config.repofolio.site = 'https://other.example'; await go(); assert.equal(h.repofolio, null); assert.deepEqual(h.repofolioByProject, {}); } finally { globalThis.fetch = real; }
});
