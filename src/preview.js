// "Open it here": run a project's own dev server (or serve its pages) on this
// computer to see what it looks like before it is deployed. Finds the ways a
// project can be started, runs one of them, reads the address from its output,
// and stops the whole process tree again. Other devices of the owner can look
// through a door that is only open on the Tailscale address and needs a key.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { run } from './util/exec.js';

const isWin = process.platform === 'win32';
const read = (f, max = 200 * 1024) => { try { return fs.statSync(f).size <= max ? fs.readFileSync(f, 'utf8') : ''; } catch { return ''; } };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const names = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

// ---------- how can this project be shown? ----------
const WEB_TOOL = /\b(vite|next|astro|nuxt|nuxi|remix|react-router|react-scripts|webpack(-dev-server)?|parcel|ng serve|vue-cli-service|svelte-kit|gatsby|docusaurus|vitepress|eleventy|storybook|http-server|live-server|serve|wrangler|expo|rsbuild|rspack|vinxi|nodemon)\b/;
const NODE_SERVER = /\b(node|tsx|bun|deno run)\b.*\b(server|app|index|main|start)[\w./-]*\.(m|c)?[jt]s\b/;
const SCRIPTS = ['dev', 'develop', 'start', 'serve', 'preview', 'storybook'];
const FRONT = ['web', 'frontend', 'client', 'app', 'site', 'ui', 'www', 'website', 'docs'];

function manager(dir) { for (const [f, m] of [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun']]) if (isFile(path.join(dir, f))) return m; return 'npm'; }
function pythonOf(root, sub) {
  for (const b of [sub, root]) for (const v of ['.venv', 'venv', 'env']) { const p = path.join(b, v, isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python'); if (isFile(p)) return p; }
  return null;
}

export function ways(root) {
  const out = []; const subs = names(root).filter((e) => e.isDirectory() && FRONT.includes(e.name.toLowerCase())).map((e) => e.name); let bundler = false;
  for (const sub of ['', ...subs]) {
    const dir = path.join(root, sub); let pkg; try { pkg = JSON.parse(read(path.join(dir, 'package.json')) || 'null'); } catch { pkg = null; } if (!pkg?.scripts) continue; const m = manager(isFile(path.join(dir, 'package-lock.json')) || sub === '' ? dir : manager(dir) === 'npm' ? root : dir);
    for (const s of SCRIPTS) {
      const v = pkg.scripts[s]; if (typeof v !== 'string' || !/^[\w:-]+$/.test(s)) continue; const web = WEB_TOOL.test(v); if (!web && !NODE_SERVER.test(v)) continue; if (/\bcli\b/.test(v)) continue;
      bundler ||= web; out.push({ id: `js:${sub}:${s}`, kind: 'script', label: `${m} run ${s}`, sub, tool: (v.match(WEB_TOOL) || ['node'])[0], cwd: dir, script: s, manager: m, install: !fs.existsSync(path.join(dir, 'node_modules')) && !(sub && fs.existsSync(path.join(root, 'node_modules'))) && Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0, built: s === 'start' && /\bnext start\b/.test(v) || s === 'preview' });
    }
  }
  for (const sub of ['', 'server', 'backend', 'app', 'api', 'src']) {
    const dir = path.join(root, sub); const files = names(dir).filter((e) => e.isFile() && /^(main|app|server|api|run|web|dashboard|streamlit_app|wsgi|asgi|manage)\.py$/i.test(e.name)).map((e) => e.name);
    for (const f of files) {
      const t = read(path.join(dir, f)); const mod = [sub, f.replace(/\.py$/, '')].filter(Boolean).join('.'); const py = pythonOf(root, dir); const add = (tool, args) => out.push({ id: `py:${mod}`, kind: 'python', label: `${tool} ${mod}`, sub, tool, cwd: root, args, python: py, missing: py ? null : 'python' });
      let v; if ((v = t.match(/^(\w+)\s*(?::\s*[\w.]+\s*)?=\s*(?:fastapi\.)?FastAPI\(/m))) add('uvicorn', ['-m', 'uvicorn', `${mod}:${v[1]}`, '--host', '127.0.0.1', '--port', '{port}']);
      else if ((v = t.match(/^(\w+)\s*=\s*(?:flask\.)?Flask\(/m))) add('flask', ['-m', 'flask', '--app', `${mod}:${v[1]}`, 'run', '--host', '127.0.0.1', '--port', '{port}']);
      else if (/^\s*(import streamlit|from streamlit)/m.test(t)) add('streamlit', ['-m', 'streamlit', 'run', path.join(sub, f), '--server.port', '{port}', '--server.address', '127.0.0.1', '--server.headless', 'true']);
      else if (/^\s*(import gradio|from gradio)/m.test(t)) add('gradio', [path.join(sub, f)]);
      else if (f.toLowerCase() === 'manage.py' && /django/i.test(t)) add('django', [path.join(sub, f), 'runserver', '127.0.0.1:{port}', '--noreload']);
    }
  }
  // plain pages; with a bundler, the index.html next to the source is only its template
  for (const sub of ['', 'public', 'web', 'site', 'www', 'docs', 'dist', 'build', 'out']) {
    if (!isFile(path.join(root, sub, 'index.html'))) continue; const built = ['dist', 'build', 'out'].includes(sub); if (bundler && !built) continue;
    out.push({ id: `static:${sub}`, kind: 'static', label: sub ? `${sub}/index.html` : 'index.html', sub, tool: 'static', cwd: path.join(root, sub), built });
  }
  const seen = new Set(); const rank = (w) => (w.missing ? 50 : 0) + (w.built ? 20 : 0) + ({ script: 0, static: 2, python: 1 }[w.kind]) + (w.sub ? 1 : 0) + (w.kind === 'script' ? SCRIPTS.indexOf(w.script) / 10 : 0);
  return out.filter((w) => !seen.has(w.id) && seen.add(w.id)).sort((a, b) => rank(a) - rank(b));
}
// what the page may know: no absolute paths, no argument lists
export const describe = (w) => ({ id: w.id, label: w.label, sub: w.sub, tool: w.tool, kind: w.kind, install: Boolean(w.install), missing: w.missing || null, built: Boolean(w.built) });

// ---------- pages without a server of their own ----------
const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', txt: 'text/plain; charset=utf-8', xml: 'application/xml', pdf: 'application/pdf', webmanifest: 'application/manifest+json' };
export function staticServer(root) {
  const real = fs.realpathSync(root);
  return http.createServer((req, res) => {
    const no = (c) => { res.writeHead(c, { 'content-type': 'text/plain' }); res.end(String(c)); }; let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return no(400); }
    if (p.split('/').some((x) => x.startsWith('.') && x !== '.well-known') || p.includes('\0')) return no(404); // .env, .git
    let f = path.join(real, p); try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); } catch { if (isFile(`${f}.html`)) f += '.html'; }
    let at; try { at = fs.realpathSync(f); } catch { return no(404); } if (at !== real && !at.startsWith(real + path.sep)) return no(404); // no links out of the folder
    const size = fs.statSync(at).size; const type = TYPES[path.extname(at).slice(1).toLowerCase()] || 'application/octet-stream'; const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2]) && size) { const a = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2])); const b = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1; if (a > b) return no(416); res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1, 'accept-ranges': 'bytes' }); return fs.createReadStream(at, { start: a, end: b }).pipe(res); }
    res.writeHead(200, { 'content-type': type, 'content-length': size, 'cache-control': 'no-store', 'accept-ranges': 'bytes' }); if (req.method === 'HEAD') return res.end(); fs.createReadStream(at).on('error', () => res.destroy()).pipe(res);
  });
}

// ---------- a door for the owner's other devices ----------
// Listens on the Tailscale address only. The first visit carries a key in the
// address, which becomes a cookie; without it nothing is passed on.
export function door({ host, port, key }) {
  const name = `ld_p_${key.slice(0, 6)}`; const target = `localhost:${port}`;
  const ok = (req) => { const c = String(req.headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(`${name}=`)); const v = c ? c.slice(name.length + 1) : ''; return v.length === key.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(key)); };
  const clean = (h) => { const o = { ...h, host: target }; if (o.origin) o.origin = `http://${target}`; if (o.cookie) o.cookie = o.cookie.split(/;\s*/).filter((x) => !x.startsWith('ld_')).join('; '); if (!o.cookie) delete o.cookie; return o; }; // LocalDeck's own cookies are nobody else's business
  const s = http.createServer((req, res) => {
    let u; try { u = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
    if (u.searchParams.get('ld') === key) { u.searchParams.delete('ld'); res.writeHead(302, { 'set-cookie': `${name}=${key}; Path=/; HttpOnly; SameSite=Lax`, location: u.pathname + u.search, 'referrer-policy': 'no-referrer' }); return res.end(); }
    if (!ok(req)) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Open this page from LocalDeck.'); }
    const up = http.request({ host, port, method: req.method, path: req.url, headers: clean(req.headers) }, (r) => { const h = { ...r.headers }; if (h.location) h.location = h.location.replace(/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/, ''); res.writeHead(r.statusCode, h); r.pipe(res); });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); }); req.pipe(up);
  });
  s.on('upgrade', (req, sock, head) => { // live reload
    if (!ok(req)) return sock.destroy(); const up = net.connect(port, host, () => { up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(clean(req.headers)).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`); if (head.length) up.write(head); sock.pipe(up).pipe(sock); }); up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy());
  });
  return s;
}

// ---------- running them ----------
const strip = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
export const urlIn = (text) => { const m = strip(text).match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::(\d{2,5}))(\/[^\s"'<>)]*)?/); return m ? { port: Number(m[1]), path: (m[2] || '/').replace(/[.,;]+$/, '') } : null; };
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const answers = (host, port) => new Promise((r) => { const c = net.connect({ host, port }); const end = (v) => { c.destroy(); r(v); }; c.setTimeout(800, () => end(false)); c.once('connect', () => end(true)); c.once('error', () => end(false)); });
const listen = (s, port, host) => new Promise((ok, no) => { s.once('error', no); s.listen(port, host, () => ok(s.address().port)); });

export class Previews {
  constructor({ save = () => {}, load = () => [], hideEnv = () => [], logger = console, maxHours = 4, waitMs = 120000 } = {}) { this.map = new Map(); this.save = save; this.left = load() || []; this.hideEnv = hideEnv; this.logger = logger; this.maxHours = maxHours; this.waitMs = waitMs; }
  env(port) { const e = { ...process.env, PORT: String(port), BROWSER: 'none', NO_COLOR: '1', FORCE_COLOR: '0', GRADIO_SERVER_PORT: String(port), PYTHONUNBUFFERED: '1' }; delete e.FORCE_COLOR; for (const k of Object.keys(e)) if (k.startsWith('LOCALDECK_')) delete e[k]; for (const k of this.hideEnv()) delete e[k]; delete e.NODE_ENV; return e; }
  view(id) { const x = this.map.get(id); if (!x) return null; return { id, state: x.state, way: x.way.id, label: x.way.label, port: x.port || null, path: x.path || '/', at: x.at, message: x.message || '', log: x.log.slice(-40), shared: Boolean(x.door) }; }
  list() { return [...this.map.keys()].map((id) => { const { log, ...v } = this.view(id); return v; }); }
  persist() { this.save([...this.map.values()].filter((x) => x.child?.pid && ['installing', 'starting', 'up'].includes(x.state)).map((x) => ({ pid: x.child.pid, mark: x.mark }))); }
  // LocalDeck was killed while something ran: stop what is still there, if it is still the same program.
  async reap(processes) { const l = this.left; this.left = []; for (const { pid, mark } of l) { const p = processes.find((y) => y.pid === pid); if (p && mark && String(p.cmd || '').includes(mark)) await this.kill(pid); } if (l.length) this.persist(); }
  async kill(pid) { if (isWin) return run('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { timeout: 15000 }); try { process.kill(-pid, 'SIGTERM'); } catch { /* gone */ } return { ok: true }; }

  spawn(x, file, args, cwd, port) {
    const c = spawn(file, args, { cwd, env: this.env(port), windowsHide: true, detached: !isWin, stdio: ['ignore', 'pipe', 'pipe'], windowsVerbatimArguments: false }); x.child = c; x.mark = args.at(-1).slice(0, 80); this.persist();
    const on = (d) => { for (const l of strip(String(d)).split(/\r?\n/)) if (l.trim()) { x.log.push(l.slice(0, 400)); if (x.log.length > 200) x.log.shift(); if (!x.found && x.state === 'starting') x.found = urlIn(l); } }; c.stdout.on('data', on); c.stderr.on('data', on);
    return new Promise((r) => { c.once('error', (e) => { x.log.push(e.message); r(-1); }); c.once('exit', (code) => r(code ?? 1)); });
  }
  js(way, args) { return isWin ? ['cmd.exe', ['/d', '/s', '/c', `${way.manager} ${args.join(' ')}`]] : [way.manager, args]; } // args are fixed words and a checked script name

  async start(id, root, wayId, { install = false } = {}) {
    const old = this.map.get(id); if (old && ['installing', 'starting', 'up'].includes(old.state)) return { ok: true, message: 'already running' };
    const all = ways(root); const way = wayId ? all.find((w) => w.id === wayId) : all[0]; if (!way) return { ok: false, message: 'nothing to open here' }; if (way.missing) return { ok: false, code: 'no-python', message: 'no Python environment in this project' }; if (way.install && !install) return { ok: false, code: 'needs-install', message: 'its packages are not installed yet' };
    const x = { way, state: 'starting', at: new Date().toISOString(), log: [], port: null }; this.map.set(id, x); this.go(id, x).catch((e) => { x.state = 'failed'; x.message = e.message; }); return { ok: true, message: 'starting' };
  }
  async go(id, x) {
    const { way } = x; x.timer = setTimeout(() => this.stop(id, 'time'), this.maxHours * 3600000); x.timer.unref?.();
    if (way.kind === 'static') { x.server = staticServer(way.cwd); x.port = await listen(x.server, 0, '127.0.0.1'); x.host = '127.0.0.1'; x.state = 'up'; return; }
    if (way.install) { x.state = 'installing'; const [f, a] = this.js(way, ['install']); const code = await this.spawn(x, f, a, way.cwd, 0); if (x.state === 'stopped') return; if (code !== 0) { x.state = 'failed'; x.message = 'install'; this.persist(); return; } x.state = 'starting'; }
    const want = await freePort(); const [f, a] = way.kind === 'python' ? [way.python, way.args.map((s) => s.replace('{port}', String(want)))] : this.js(way, ['run', way.script]);
    const done = this.spawn(x, f, a, way.cwd, want); let code = null; done.then((c) => { code = c; if (x.state === 'stopped') return; x.state = 'failed'; x.message = 'exit'; this.closeDoor(x); this.persist(); });
    const end = Date.now() + this.waitMs;
    while (code === null && x.state === 'starting' && Date.now() < end) {
      for (const p of new Set([x.found?.port, want].filter(Boolean))) for (const h of ['127.0.0.1', '::1']) if (x.state === 'starting' && await answers(h, p)) { x.port = p; x.host = h; x.path = x.found?.port === p ? x.found.path : '/'; x.state = 'up'; }
      if (x.state === 'starting') await new Promise((r) => setTimeout(r, 400));
    }
    if (x.state === 'starting' && code === null) { x.message = 'timeout'; await this.stop(id, 'timeout'); x.state = 'failed'; }
  }
  // An address for another device: opened on demand, closed with the preview.
  async share(id, { ip, name }) {
    const x = this.map.get(id); if (x?.state !== 'up') return { ok: false, message: 'not running' }; if (!ip) return { ok: false, code: 'no-tailscale', message: 'Tailscale is not connected' };
    if (!x.door) { const key = crypto.randomBytes(18).toString('base64url'); const s = door({ host: x.host, port: x.port, key }); try { x.doorPort = await listen(s, 0, ip); } catch (e) { return { ok: false, message: e.message }; } x.door = s; x.key = key; }
    return { ok: true, url: `http://${name || ip}:${x.doorPort}${x.path || '/'}${(x.path || '').includes('?') ? '&' : '?'}ld=${x.key}` };
  }
  closeDoor(x) { x.door?.closeAllConnections?.(); x.door?.close(); x.door = null; }
  async stop(id, why = '') {
    const x = this.map.get(id); if (!x) return { ok: false, message: 'not running' }; const live = ['installing', 'starting', 'up'].includes(x.state); x.state = 'stopped'; x.message = why; clearTimeout(x.timer); this.closeDoor(x); x.server?.closeAllConnections?.(); x.server?.close();
    if (live && x.child?.pid && x.child.exitCode === null) await this.kill(x.child.pid); this.persist(); return { ok: true, message: 'stopped' };
  }
  async stopAll() { await Promise.all([...this.map.keys()].map((id) => this.stop(id))); }
}
