// 0.8: opening a project on this computer, looks, and the wider AI picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Previews, describe, door, staticServer, urlIn, ways } from '../src/preview.js';
import { Landscape, parseList, tools, verdict } from '../src/ai/landscape.js';
import { LOOK as SERVER_LOOK, Picture, cleanLook, imageType } from '../src/look.js';
import { LOOK, PRESETS, contrast, hex, palette, rgb, toLch, unpack } from '../web/look.js';
import { scanProject } from '../src/ai/scan.js';
import { KeyStore } from '../src/ai/keys.js';
import { createServer } from '../src/server/http.js';
import { DEFAULTS, merge } from '../src/config.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ld-pv-')); const put = (d, f, s = '') => { const p = path.join(d, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p; }; const pkg = (scripts, more = {}) => JSON.stringify({ scripts, ...more });
const until = async (fn, sec = 40) => { const end = Date.now() + sec * 1000; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 100)); } };
const listen = (s, host = '127.0.0.1') => new Promise((r) => s.listen(0, host, () => r(s.address().port)));

test('how can a project be shown: scripts, Python, plain pages, best one first', () => {
  const d = tmp(); const ids = (x) => ways(path.join(d, x)).map((w) => w.id);
  put(d, 'vite/package.json', pkg({ dev: 'vite', build: 'vite build', preview: 'vite preview', test: 'vitest' }, { devDependencies: { vite: '1' } })); put(d, 'vite/index.html'); put(d, 'vite/dist/index.html'); assert.deepEqual(ids('vite'), ['js::dev', 'js::preview', 'static:dist'], 'the index.html of a bundler is a template'); assert.equal(ways(path.join(d, 'vite'))[0].install, true);
  put(d, 'node/package.json', pkg({ start: 'node server.js' })); put(d, 'node/public/index.html'); put(d, 'node/pnpm-lock.yaml'); const n = ways(path.join(d, 'node')); assert.deepEqual(n.map((w) => [w.id, w.label]), [['js::start', 'pnpm run start'], ['static:public', 'public/index.html']]); assert.equal(n[0].install, false);
  put(d, 'cli/package.json', pkg({ dev: 'tsx src/cli.ts', start: 'electron .' })); assert.deepEqual(ids('cli'), []); put(d, 'odd/package.json', pkg({ 'dev && calc': 'vite', dev: 3 })); assert.deepEqual(ids('odd'), []);
  put(d, 'mono/frontend/package.json', pkg({ dev: 'next dev' })); assert.deepEqual(ways(path.join(d, 'mono')).map((w) => [w.id, w.sub]), [['js:frontend:dev', 'frontend']]);
  put(d, 'py/server/main.py', 'from fastapi import FastAPI\napi: FastAPI = FastAPI(title="x")\n'); let w = ways(path.join(d, 'py')); assert.equal(w[0].missing, 'python'); put(d, `py/.venv/${process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'}`); [w] = ways(path.join(d, 'py')); assert.equal(w.missing, null); assert.ok(w.args.includes('server.main:api'));
  assert.ok(!JSON.stringify(ways(path.join(d, 'py')).map(describe)).includes(d.replace(/\\/g, '\\\\')), 'no paths for the page'); put(d, 'page/index.html'); assert.deepEqual(ids('page'), ['static:']); assert.deepEqual(ids('nothing'), []); fs.rmSync(d, { recursive: true });
});

test('the address a dev server prints', () => {
  assert.deepEqual(urlIn('  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/app/\x1b[39m'), { port: 5173, path: '/app/' }); assert.deepEqual(urlIn('- Local: http://localhost:3000'), { port: 3000, path: '/' }); assert.deepEqual(urlIn('Uvicorn running on http://127.0.0.1:8123 (Press CTRL+C to quit)'), { port: 8123, path: '/' }); assert.equal(urlIn('docs: https://vite.dev/config'), null); assert.deepEqual(urlIn('ready at http://[::]:4000/.'), { port: 4000, path: '/' });
});

test('plain pages: only what belongs to the page', async () => {
  const d = tmp(); put(d, 'site/index.html', '<h1>hi'); put(d, 'site/about.html', 'about'); put(d, 'site/a/index.html', 'deep'); put(d, 'site/.env', 'KEY=1'); put(d, 'secret.txt', 'no'); put(d, 'site/v.mp4', '0123456789'); const s = staticServer(path.join(d, 'site')); const port = await listen(s); const get = (p, h) => new Promise((r) => { http.get({ port, path: p, headers: h }, (x) => { let b = ''; x.on('data', (c) => { b += c; }); x.on('end', () => r([x.statusCode, b, x.headers])); }); });
  assert.equal((await get('/'))[1], '<h1>hi'); assert.equal((await get('/about'))[1], 'about'); assert.equal((await get('/a'))[1], 'deep'); for (const p of ['/.env', '/../secret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/x%00', '/%', '/none']) assert.ok((await get(p))[0] >= 400, p); const r = await get('/v.mp4', { range: 'bytes=2-4' }); assert.deepEqual([r[0], r[1], r[2]['content-range']], [206, '234', 'bytes 2-4/10']); s.close(); fs.rmSync(d, { recursive: true });
});

test('running one: starts, finds its own port, hides our keys, stops the whole tree', async () => {
  const d = tmp(); let saved = [];
  // ignores PORT and picks its own, as Vite does; reports what it was given
  put(d, 'app/package.json', pkg({ dev: 'node server.js' })); put(d, 'app/server.js', "const s=require('http').createServer((q,r)=>r.end(JSON.stringify({a:process.env.ANTHROPIC_API_KEY||null,l:Object.keys(process.env).filter(k=>k.startsWith('LOCALDECK_')).length})));setTimeout(()=>s.listen(0,'127.0.0.1',()=>console.log('  Local: http://localhost:'+s.address().port+'/start')),300)");
  put(d, 'bad/package.json', pkg({ dev: 'node app.js' })); put(d, 'bad/app.js', "console.error('cannot find config');process.exit(3)"); put(d, 'page/index.html', 'static'); put(d, 'need/package.json', pkg({ dev: 'vite' }, { dependencies: { vite: '1' } }));
  const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, LOCALDECK_X: process.env.LOCALDECK_X }; process.env.ANTHROPIC_API_KEY = 'typed-into-localdeck'; process.env.LOCALDECK_X = '1';
  const p = new Previews({ save: (l) => { saved = l; }, hideEnv: () => ['ANTHROPIC_API_KEY'] });
  try {
    assert.equal((await p.start('app', path.join(d, 'app'))).ok, true); assert.equal((await p.start('app', path.join(d, 'app'))).message, 'already running'); const v = await until(() => (p.view('app').state === 'up' ? p.view('app') : null)); assert.equal(v.path, '/start'); assert.ok(saved[0].pid && saved[0].mark.includes('dev'));
    const url = `http://127.0.0.1:${v.port}/`; assert.deepEqual(await (await fetch(url)).json(), { a: null, l: 0 }); assert.ok(!('log' in p.list()[0]));
    // another device: closed without the key, open with it, and our own cookies stay home
    const s = await p.share('app', { ip: '127.0.0.1', name: 'localhost' }); const at = new URL(s.url); assert.equal((await fetch(`http://127.0.0.1:${at.port}/`)).status, 403); const r = await fetch(s.url, { redirect: 'manual' }); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/start'); assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/); assert.equal((await fetch(`http://127.0.0.1:${at.port}/`, { headers: { cookie: r.headers.get('set-cookie').split(';')[0] } })).status, 200);
    await p.stop('app'); await until(async () => !await fetch(url).catch(() => null)); assert.equal(await fetch(`http://127.0.0.1:${at.port}/`).catch(() => 'closed'), 'closed'); assert.deepEqual(saved, []); assert.equal(p.view('app').state, 'stopped');
    await p.start('bad', path.join(d, 'bad')); const b = await until(() => (p.view('bad').state === 'failed' ? p.view('bad') : null)); assert.ok(b.log.join('\n').includes('cannot find config'));
    await p.start('page', path.join(d, 'page')); const g = await until(() => (p.view('page').state === 'up' ? p.view('page') : null)); assert.equal(await (await fetch(`http://127.0.0.1:${g.port}/`)).text(), 'static');
    assert.equal((await p.start('need', path.join(d, 'need'))).code, 'needs-install'); assert.equal((await p.start('app', path.join(d, 'app'), 'js::nope')).ok, false); assert.equal((await p.share('page', { ip: null })).code, 'no-tailscale'); assert.equal((await p.stop('zz')).ok, false);
  } finally { await p.stopAll(); for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  const killed = []; const q = new Previews({ load: () => [{ pid: 11, mark: 'npm run dev' }, { pid: 12, mark: 'npm run dev' }] }); q.kill = async (pid) => killed.push(pid); await q.reap([{ pid: 11, cmd: 'cmd.exe /d /s /c "npm run dev"' }, { pid: 12, cmd: 'notepad.exe' }]); assert.deepEqual(killed, [11], 'a reused number is somebody else'); fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('the door passes on what the page needs, and nothing of ours', async () => {
  let seen; const up = http.createServer((q, r) => { seen = q.headers; r.writeHead(302, { location: `http://localhost:${up.address().port}/next` }); r.end(); }); up.on('upgrade', (q, s) => { s.write('HTTP/1.1 101 Switching Protocols\r\n\r\nhello'); s.end(); }); const port = await listen(up); const key = 'k'.repeat(24); const s = door({ host: '127.0.0.1', port, key }); const at = await listen(s); const cookie = `ld_p_kkkkkk=${key}; ld_session=secret; theme=dark`;
  const r = await fetch(`http://127.0.0.1:${at}/x`, { redirect: 'manual', headers: { cookie, origin: 'http://phone:1' } }); assert.equal(r.headers.get('location'), '/next'); assert.equal(seen.cookie, 'theme=dark'); assert.equal(seen.host, `localhost:${port}`); assert.equal(seen.origin, `http://localhost:${port}`);
  const ws = (c) => new Promise((ok) => { const k = net.connect(at, '127.0.0.1', () => k.write(`GET /hmr HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n${c ? `Cookie: ${c}\r\n` : ''}\r\n`)); let b = ''; k.on('data', (y) => { b += y; }); k.on('close', () => ok(b)); k.on('error', () => ok(b)); }); assert.match(await ws(cookie), /101[\s\S]*hello/); assert.equal(await ws(''), ''); s.close(); up.close();
});

test('previews API: signed in only', async () => {
  const d = tmp(); put(d, 'p/index.html', 'x'); const previews = new Previews(); const hub = { on() {}, audit() {}, services: [], projects: [{ id: 'p', name: 'p', path: path.join(d, 'p') }], state: { statuses: {} }, previews }; const server = createServer({ hub, config: merge(DEFAULTS, { stateDir: d, auth: { token: 't' } }), logger: { warn() {}, error() {}, log() {} } }); const port = await listen(server);
  const call = async (p, body, h = { authorization: 'Bearer t' }) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-localdeck': '1', ...h }, body: body && (body instanceof Uint8Array ? body : JSON.stringify(body)) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  try {
    for (const [p, b] of [['/api/projects/ways?id=p'], ['/api/projects/preview', { id: 'p' }], ['/api/look/image'], ['/api/look/image', new Uint8Array(20)], ['/api/ai/landscape'], ['/api/ai/try', { model: 'x', prompt: 'y' }]]) assert.equal((await call(p, b, {})).s, 401, p);
    assert.equal((await call('/api/projects/ways?id=p')).j.ways[0].id, 'static:'); assert.equal((await call('/api/projects/preview', { id: 'p' })).s, 200); await until(() => previews.view('p').state === 'up'); assert.equal((await call('/api/projects/ways?id=p')).j.preview.state, 'up'); assert.equal((await call('/api/projects/preview', { id: 'p', op: 'share' })).j.code, 'no-tailscale'); assert.equal((await call('/api/projects/preview', { id: 'p', op: 'stop' })).s, 200);
    assert.equal((await call('/api/look/image', new TextEncoder().encode('<svg onload="x">              '))).s, 400); const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]); const r = await call('/api/look/image', png); assert.equal(r.s, 200); const i = await fetch(`http://127.0.0.1:${port}/api/look/image?v=${r.j.v}`, { headers: { authorization: 'Bearer t' } }); assert.equal(i.headers.get('content-type'), 'image/png'); assert.equal((await call('/api/look/image', new Uint8Array(13 * 1048576))).s, 413);
  } finally { await previews.stopAll(); server.closeAllConnections?.(); server.close(); fs.rmSync(d, { recursive: true, force: true }); }
});

test('Claude models: current, newer, on the way out, gone', async () => {
  const md = '| API model name | Current state | Deprecated | Tentative retirement date |\n| :-- | :-- | :-- | :-- |\n| claude-opus-5-6 | Active | N/A | Not sooner than December 21, 2027 |\n| claude-opus-5 | Active | N/A | Not sooner than July 24, 2027 |\n| `claude-opus-4-5-20251101` | Deprecated | November 23, 2026 | January 22, 2027 |\n| claude-3-haiku-20240307 | Retired | February 19, 2026 | April 20, 2026 |\n| claude-haiku-5-5 | Active | N/A | Not sooner than October 7, 2027 |\n| January 22, 2027 | `claude-x` | y |\n';
  const l = parseList(md); assert.equal(l.length, 5); assert.deepEqual(verdict('claude-opus-5-6', l), { state: 'current', to: null, date: null }); assert.deepEqual(verdict('claude-opus-5', l), { state: 'newer', to: 'claude-opus-5-6', date: null }); assert.deepEqual(verdict('claude-opus-4-5', l), { state: 'deprecated', to: 'claude-opus-5-6', date: '2027-01-22' }); assert.deepEqual(verdict('claude-3-haiku-20240307', l), { state: 'retired', to: 'claude-haiku-5-5', date: '2026-04-20' }); assert.equal(verdict('claude-next', l), null);
  let saved; let calls = 0; const f = async (u) => { calls++; return u.endsWith('.md') ? { ok: true, text: async () => md + md.replaceAll('claude-', 'claude-x-') } : { ok: true, json: async () => ({ status: { indicator: 'minor', description: 'Slow' } }) }; }; const x = new Landscape({ fetchImpl: f, load: () => ({ at: '2020-01-01', models: l }), save: (v) => { saved = v; } }); await x.refresh(); assert.ok(saved.models.length >= 5); assert.equal(x.status.list[0].level, 'minor'); const n = calls; await x.refresh(); assert.equal(calls, n, 'not asked again at once');
  const down = new Landscape({ fetchImpl: async () => { throw new Error('offline'); }, load: () => ({ at: '2020-01-01', models: l }) }); await down.refresh(); assert.equal(down.list.models, l); assert.deepEqual(down.status.list, []);
});

test('AI tools: names only', () => {
  const d = tmp(); put(d, '.claude/x'); put(d, '.claude.json', JSON.stringify({ mcpServers: { localdeck: { command: 'node', env: { KEY: 'sk-secret' } }, '<b>': {} } })); put(d, '.codex/config.toml', '[mcp_servers.files]\ncommand = "x"\n[mcp_servers.files.env]\nTOKEN = "sk-secret"\n'); const t = tools({ home: d, env: { APPDATA: path.join(d, 'none') }, platform: 'win32' }); assert.deepEqual(t.map((x) => [x.id, x.mcp]), [['claude-code', ['localdeck']], ['codex', ['files']]]); assert.ok(!JSON.stringify(t).includes('secret')); fs.rmSync(d, { recursive: true });
});

test('AI scan: where it is used, and a route of its own is not Ollama', async () => {
  const d = tmp(); put(d, 'app/api/chat/route.ts', "import Anthropic from '@anthropic-ai/sdk';\nfetch('/api/chat'); const m = 'claude-haiku-5-5';"); put(d, 'tests/x.test.ts', "'claude-opus-5-5'"); put(d, 'CLAUDE.md', '# hi'); put(d, '.env', 'ANTHROPIC_API_KEY=sk-secret'); put(d, '.env.example', 'ANTHROPIC_API_KEY='); put(d, '.mcp.json', '{"mcpServers":{"db":{"env":{"P":"sk-secret"}}}}'); const r = await scanProject(d);
  assert.deepEqual(r.providers.map((p) => p.id), ['anthropic']); assert.deepEqual(r.providers[0].where, [{ file: 'app/api/chat/route.ts', models: ['claude-haiku-5-5'] }]); assert.equal(r.providers[0].env, 'ANTHROPIC_API_KEY'); assert.deepEqual([r.guides[0].file, r.mcp, r.envFile], ['CLAUDE.md', ['db'], true]); assert.ok(!JSON.stringify(r).includes('secret')); put(d, 'b/llm.py', "OLLAMA = 'http://x'\nrequests.post(OLLAMA + '/api/generate')"); assert.ok((await scanProject(d)).providers.some((p) => p.id === 'ollama')); fs.rmSync(d, { recursive: true });
});

test('keys lent to this process are named, so they can be kept back', () => { const d = tmp(); const env = { OPENAI_API_KEY: 'from-the-system' }; const k = new KeyStore({ stateDir: d, env }); k.set('anthropic', 'typed-by-hand'); assert.deepEqual(k.lent(), ['ANTHROPIC_API_KEY']); fs.rmSync(d, { recursive: true }); });

test('looks: the server only keeps numbers, colours and known words', () => {
  assert.deepEqual(SERVER_LOOK, LOOK, 'page and server agree on the default'); assert.equal(cleanLook('x'), null); const o = cleanLook({ mode: 'light', accent: 'red;} body{display:none', tone: '#ABCDEF', background: 'url(x)', dim: 900, blur: '7', glass: null, font: 'mono', motion: 'no', v: '../x', extra: '<script>' }); assert.deepEqual(o, { ...LOOK, mode: 'light', tone: '#abcdef', dim: 80, blur: 7, font: 'mono' });
  for (const p of Object.values(PRESETS)) assert.deepEqual(cleanLook({ ...LOOK, ...p }), { ...LOOK, ...p }); assert.equal(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null); const d = tmp(); const q = new Picture(d); assert.equal(q.save(Buffer.from('GIF89a..........')).ok, false); assert.equal(q.save(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20)])).ok, true); assert.equal(q.find().type, 'image/jpeg'); q.remove(); assert.equal(q.find(), null); fs.rmSync(d, { recursive: true }); assert.equal(unpack('not a code'), null);
});

test('looks: text stays readable whatever colour is picked', () => {
  assert.deepEqual(rgb(hex(...toLch('#3a7bd5'))), rgb('#3a7bd5'));
  for (const mode of ['dark', 'light']) for (let h = 0; h < 360; h += 20) for (const C of [0, 0.08, 0.2]) for (const colour of [0, 60, 100]) { const p = palette({ mode, accent: hex(0.7, C, h), colour }); const at = `${mode} ${h} ${C} ${colour}`; assert.ok(contrast(p.text, p.surface) >= 7, at); assert.ok(contrast(p.text2, p.surface) >= 6.9, at); assert.ok(contrast(p.text3, p.surface) >= 4.5, at); assert.ok(contrast(p.accent, p.surface) >= 4.5, at); assert.ok(contrast('#ffffff', p.strong) >= 4.45, at); }
});
