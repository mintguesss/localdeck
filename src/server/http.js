// HTTP API + static UI. Every route except /api/health and the login needs a
// session cookie or a bearer token. Writes also need the X-LocalDeck header,
// which a cross-site form or image can't send.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { aboutOf } from '../about.js';
import { saveConfig } from '../config.js';
import { validate } from '../config.js';
import { extraRoutes } from './routes-extra.js';
import { computerRoutes } from './routes-computer.js';
import { agentRoutes } from './routes-agents.js';
import { widgetData, metricsText } from './widgets.js';
import { PairBook, cleanCode, fromElsewhere, isDirectLocal, reachableUrl } from './pair.js';
import { peerOf } from '../link.js';
import { Via, atPath } from './via.js';
import { allRoutes } from './routes-all.js';
import { shareRoutes } from './routes-share.js';
import { localAnswerer } from '../ai/assistant.js';
import { Picture } from '../look.js';
export { isDirectLocal };

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

export function sessionValue(token) { return crypto.createHmac('sha256', token).update('localdeck-session-v1').digest('base64url'); }

function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* not one of ours */ } }
  return out;
}

export function isAuthed(req, token) {
  if (!token) return false;
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ') && safeEqual(h.slice(7), token)) return true;
  const c = cookies(req).ld_session;
  return Boolean(c) && safeEqual(c, sessionValue(token));
}

// Read-only access (/metrics, /api/widget): the login token, or the read token
// as a bearer token or ?key=, so dashboards and phone widgets can use a URL.
export function isReadAuthed(req, url, config) {
  if (config.demo || isAuthed(req, config.auth.token)) return true;
  if (peerOf(req, config)) return true;
  const rt = config.auth.readToken; if (!rt) return false;
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ') && safeEqual(h.slice(7), rt)) return true;
  const k = url.searchParams.get('key');
  return Boolean(k) && safeEqual(k, rt);
}

async function rawBody(req, limit) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('body too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function body(req, limit = 256 * 1024) {
  const b = await rawBody(req, limit); if (!b.length) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { throw Object.assign(new Error('bad JSON'), { status: 400 }); }
}

function send(res, status, data, headers = {}) {
  const text = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(text);
}

export function publicConfig(cfg) { // about: read from the projects' own files, kept for half an hour
  return {
    ui: cfg.ui, tickSeconds: cfg.tickSeconds,
    services: cfg.services.map((s) => ({ id: s.id, name: s.name, about: aboutOf(s), project: s.project, ports: s.ports, health: s.health, optional: s.optional, dependsOn: s.dependsOn, startup: s.startup, gpu: s.gpu, log: Boolean(s.log), url: s.url, notes: s.notes, self: Boolean(s.self), restart: s.restart, deploy: s.deploy ? { steps: s.deploy.steps || [] } : undefined })),
    gpu: cfg.gpu, rules: cfg.rules, maintenance: cfg.maintenance,
    notify: { minLevel: cfg.notify.minLevel, channels: (cfg.notify.channels || []).map((c) => ({ type: c.type, enabled: c.enabled !== false })) },
    ai: { provider: cfg.ai.provider }, mcp: cfg.mcp, demo: Boolean(cfg.demo), setupDone: Boolean(cfg.setupDone), computer: { enabled: cfg.computer?.enabled !== false }, linked: cfg.demo ? true : (cfg.peers || []).some((p) => p.linkKey), linkedTo: (cfg.peers || []).filter((p) => cfg.demo || p.linkKey).map((p) => p.name),
  };
}

export function createServer({ hub, config, assistant, logger = console, rebuildAssistant = async () => {}, restart = null }) {
  if (assistant !== undefined && !hub.assistant) hub.assistant = assistant;
  const failed = new Map(); const pairs = new PairBook(); const via = hub.via || new Via(); const picture = new Picture(config.stateDir || '.');
  // Signing in, by token or by pairing code: five wrong tries from one address lock it for a minute.
  // The forwarded address counts only when something on this computer (tailscale serve, a reverse proxy) passed it on.
  const from = (req) => { const a = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''); return (['127.0.0.1', '::1'].includes(a) && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim().slice(0, 60)) || a; };
  const isSecure = (req) => req.headers['x-forwarded-proto'] === 'https' || Object.keys(req.headers).some((k) => k.startsWith('tailscale-'));
  const locked = (req) => (failed.get(from(req))?.until || 0) > Date.now();
  const missed = (req, why) => {
    if (failed.size > 1000) failed.clear(); const f = failed.get(from(req)) || { n: 0, until: 0 }; f.n++; if (f.n >= 5) { f.until = Date.now() + 60000; f.n = 0; } failed.set(from(req), f);
    hub.audit?.({ actor: 'login', action: 'login', ok: false, message: `${why}, from ${from(req)}` });
  };
  const signIn = (req, res, how) => {
    failed.delete(from(req)); if (how) hub.audit?.({ actor: 'login', action: 'login', ok: true, message: `${how}, from ${from(req)}` });
    return send(res, 200, { ok: true }, config.auth.token ? { 'set-cookie': `ld_session=${sessionValue(config.auth.token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${isSecure(req) ? '; Secure' : ''}` } : {});
  };
  const clients = new Set();
  const push = (event, data) => { const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const res of clients) res.write(msg); };
  hub.on('state', (s) => push('state', s));
  hub.on('projects', (p) => push('projects', p));
  let aiSoon = null; hub.on('ai', () => { aiSoon ||= setTimeout(() => { aiSoon = null; push('ai', hub.aiBrief()); }, 250); }); // many small steps, one message
  hub.on('share', (x) => push('share', x)); hub.on('starting', (x) => push('starting', x));
  setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000).unref();
  setInterval(() => { if (clients.size && hub.pulse) push('pulse', hub.pulse()); }, 1500).unref();

  const server = http.createServer(async (req, res) => {
    let url; try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, { error: 'bad address' }); }
    const p = url.pathname;
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    if (!config.demo && hub.guests && /^\/(api|at)\//.test(p) && isAuthed(req, config.auth.token)) hub.guests.saw(from(req), req.headers['user-agent'], res).catch(() => {});
    try {
      if (p === '/metrics' || p === '/api/widget') {
        if (!isReadAuthed(req, url, config)) return send(res, 401, { error: 'read token required: ?key=<readToken> or Authorization: Bearer' });
        if (p === '/metrics') { res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store' }); return res.end(metricsText(hub)); }
        const who = peerOf(req, config); if (who) hub.links?.hear(who);
        return send(res, 200, widgetData(hub), { 'access-control-allow-origin': '*' });
      }
      // A linked computer, shown at this address.
      const there = p.match(/^\/at\/([^/]+)(\/.*)?$/);
      if (there) {
        const [, who, rest] = there; const isApi = Boolean(rest?.startsWith('/api/')); const away = (to) => { res.writeHead(302, { location: to, 'cache-control': 'no-store' }); res.end(); };
        if (!isAuthed(req, config.auth.token)) return isApi ? send(res, 401, { error: 'login required' }) : away('/');
        if (req.method !== 'GET' && req.headers['x-localdeck'] !== '1') return send(res, 403, { error: 'missing X-LocalDeck header' });
        let name = ''; try { name = decodeURIComponent(who); } catch { /* not a name */ } const peer = (config.peers || []).find((x) => x.name === name && x.linkKey);
        const fail = (code) => (isApi ? send(res, 502, { error: code, code }) : away(`/?away=${code}`));
        if (!peer || rest?.startsWith('/at/')) return fail('link_gone'); if (!rest) return away(atPath(name));
        return await via.show(req, res, peer, rest + url.search, req.method === 'GET' ? null : await rawBody(req, 13 * 1048576), fail);
      }
      if (!p.startsWith('/api/')) return serveStatic(p, req, res);
      if (p === '/api/health') return send(res, 200, { ok: true, name: 'localdeck', tick: hub.state.tick, demo: Boolean(config.demo) });

      if (p === '/api/login' && req.method === 'POST') {
        if (locked(req)) return send(res, 429, { error: 'too many attempts, wait a minute', code: 'login_locked' });
        const tok = String((await body(req)).token || '');
        if (!config.auth.token || !safeEqual(tok, config.auth.token)) {
          const read = Boolean(config.auth.readToken) && safeEqual(tok, config.auth.readToken);
          missed(req, read ? 'read-only token' : `wrong token (${tok.length} characters)`);
          return send(res, 401, read ? { error: 'this is the read-only token', code: 'login_read_token' } : { error: 'wrong token', code: 'login_wrong' });
        }
        return signIn(req, res);
      }
      if (p === '/api/pair/claim' && req.method === 'POST') {
        if (locked(req)) return send(res, 429, { error: 'too many attempts, wait a minute', code: 'login_locked' });
        const b = await body(req); const who = b.key && hub.links?.tickets.take(b.key); if (who) return signIn(req, res, `switched over from ${who}`);
        if (!pairs.claim({ code: b.code, key: b.key })) {
          const of = !b.key && !config.demo && cleanCode(b.code).length === 8 && await hub.links?.vouch(b.code); if (of) return signIn(req, res, `pairing code made on ${of}`);
          missed(req, 'wrong or expired pairing code'); return send(res, 401, { error: 'wrong or expired code', code: 'pair_wrong' });
        }
        return signIn(req, res, 'pairing code');
      }
      // A linked computer asks whether a code typed there was made here.
      if (p === '/api/peers/code' && req.method === 'POST') {
        const who = config.demo ? null : peerOf(req, config); if (!who) return send(res, 401, { error: 'not linked', code: 'link_need_code' });
        if (!pairs.claim({ code: (await body(req)).code })) return send(res, 401, { error: 'wrong or expired code', code: 'pair_wrong' });
        hub.audit?.({ actor: 'login', action: 'login', ok: true, message: `pairing code used to sign in at ${who.name}` }); return send(res, 200, { ok: true });
      }
      // Another LocalDeck: linking the two (with a pairing code or this one's login
      // token), and a sign-in for a browser that switches over from there.
      if ((p === '/api/peers/accept' || p === '/api/peers/ticket') && req.method === 'POST') {
        if (config.demo || !hub.links) return send(res, 400, { error: 'not in demo mode', code: 'link_demo' });
        if (req.headers['x-localdeck'] !== '1') return send(res, 403, { error: 'missing X-LocalDeck header' });
        const who = peerOf(req, config); const trusted = Boolean(who) || isAuthed(req, config.auth.token);
        if (p === '/api/peers/ticket') { if (!trusted) return send(res, 401, { error: 'not linked', code: 'link_need_code' }); return send(res, 200, { ticket: hub.links.tickets.make(who?.name || 'another computer'), via: 1 }); }
        if (locked(req)) return send(res, 429, { error: 'too many attempts, wait a minute', code: 'login_locked' });
        const b = await body(req);
        if (!trusted && !b.code) return send(res, 401, { error: 'a pairing code is needed', code: 'link_need_code' });
        if (!trusted && !pairs.claim({ code: b.code })) { missed(req, 'wrong or expired pairing code'); return send(res, 401, { error: 'wrong or expired code', code: 'pair_wrong' }); }
        failed.delete(from(req)); const r = hub.links.accept({ name: b.name, url: b.url, key: b.key, from: `from ${from(req)}` });
        return send(res, r.ok ? 200 : 400, r.ok ? r : { error: r.code, code: r.code });
      }
      if (p === '/api/logout' && req.method === 'POST') return send(res, 200, { ok: true }, { 'set-cookie': 'ld_session=; Path=/; Max-Age=0' });

      // GPU leases: local programs may call without a token.
      // So can AI call reports: a local script can log which model it called.
      // and out-of-memory reports.
      const leaseRoute = p.startsWith('/api/gpu/lease') || ((p === '/api/ai/calls' || p === '/api/gpu/oom') && req.method === 'POST');
      const authed = Boolean(config.demo) || isAuthed(req, config.auth.token);
      if (!authed && !(leaseRoute && isDirectLocal(req) && !fromElsewhere(req))) return send(res, 401, { error: 'login required' });
      if (req.method !== 'GET' && !leaseRoute && req.headers['x-localdeck'] !== '1') return send(res, 403, { error: 'missing X-LocalDeck header' });

      const ctx = () => ({ gpu: hub.state.gpu, gpus: hub.state.gpus, services: hub.services, statuses: hub.state.statuses || {} });

      if (p === '/api/gpu/lease' && req.method === 'POST') {
        const b = await body(req);
        const mb = Number(b.mb);
        if (!b.client || !Number.isFinite(mb) || mb <= 0 || mb > 1e6) return send(res, 400, { error: 'need client and mb' });
        if (b.owner && !hub.service(b.owner)) return send(res, 400, { error: `unknown owner ${b.owner}` });
        if (b.gpu != null && b.gpu !== 'auto' && !Number.isInteger(b.gpu)) return send(res, 400, { error: 'gpu must be a number or "auto"' });
        const r = await hub.scheduler.requestLease({ client: b.client, mb, gpu: b.gpu ?? undefined, priority: Number.isFinite(b.priority) ? b.priority : undefined, owner: b.owner, ttlSec: Math.min(Number(b.ttlSec) || 600, 86400) }, ctx());
        hub.audit({ actor: authed ? 'api' : 'local-client', action: 'lease', client: b.client, mb, decision: r.decision });
        return send(res, r.decision === 'grant' ? 200 : 202, r);
      }
      let m;
      if ((m = p.match(/^\/api\/gpu\/lease\/([\w-]+)\/renew$/)) && req.method === 'POST') {
        const b = await body(req); const l = hub.scheduler.renewLease(m[1], Math.min(Number(b.ttlSec) || 600, 86400));
        return l ? send(res, 200, { lease: l }) : send(res, 404, { error: 'no such lease' });
      }
      if ((m = p.match(/^\/api\/gpu\/lease\/([\w-]+)$/)) && req.method === 'DELETE') return send(res, 200, { released: hub.scheduler.releaseLease(m[1]) });
      if (p === '/api/ai/calls' && req.method === 'POST') {
        const b = await body(req);
        if (!b.model) return send(res, 400, { error: 'need model' });
        hub.calls.add({ provider: b.provider, model: b.model, ok: b.ok, ms: b.ms, error: b.error, source: 'api', project: b.project || String(req.headers['x-localdeck-client'] || '') });
        return send(res, 200, { ok: true });
      }
      if (p === '/api/gpu/oom' && req.method === 'POST') {
        const b = await body(req);
        const client = String(b.client || b.service || '').replace(/[^\p{L}\p{N} ._:/-]/gu, '').slice(0, 60); if (!client) return send(res, 400, { error: 'need client or service' });
        const e = hub.recordOom({ service: hub.service(b.service) ? b.service : null, client, line: String(b.message || 'reported by the program'), tried: Number(b.triedMB) > 0 ? Math.round(Number(b.triedMB)) : null });
        return send(res, 200, { id: e.id, advice: e.advice });
      }
      if (leaseRoute && !authed) return send(res, 404, { error: 'not found' });

      if (p === '/api/pair' && req.method === 'POST') {
        const url = reachableUrl({ host: req.headers.host, secure: isSecure(req), serve: hub.state.tailscale?.serve || [], port: config.server.port });
        hub.audit?.({ actor: 'ui', action: 'pair', ok: true, message: 'made a pairing code' });
        return send(res, 200, { ...pairs.create(), url });
      }
      if ((m = p.match(/^\/api\/pair\/([a-f0-9]+)$/))) {
        if (req.method === 'DELETE') { pairs.cancel(m[1]); return send(res, 200, { ok: true }); }
        if (req.method === 'GET') return send(res, 200, pairs.status(m[1]));
      }
      if (p === '/api/look/image') {
        if (req.method === 'GET') { const i = picture.find(); if (!i) return send(res, 404, { error: 'no picture' }); res.writeHead(200, { 'content-type': i.type, 'content-length': i.bytes, 'cache-control': 'private, max-age=31536000' }); return fs.createReadStream(i.file).pipe(res); }
        if (req.method === 'POST') { const r = picture.save(await rawBody(req, 12 * 1048576)); return send(res, r.ok ? 200 : 400, r); }
        if (req.method === 'DELETE') return send(res, 200, picture.remove());
      }
      if (p === '/api/state') return send(res, 200, hub.state);
      if (p === '/api/config') return send(res, 200, { ...publicConfig(config), battery: hub.battery ?? null });
      if (p === '/api/projects') return send(res, 200, hub.projects);
      if (p === '/api/projects/groups') return send(res, 200, config.projectGroups || {});
      if (p === '/api/maintenance') return send(res, 200, hub.maintenance());
      if (p === '/api/gpu') {
        return send(res, 200, {
          history: hub.history, histories: Object.keys(hub.histories || {}).length > 1 ? hub.histories : undefined, scheduler: hub.scheduler.last, log: hub.scheduler.log, leases: [...hub.scheduler.leases.values()],
          preempted: Object.fromEntries(hub.scheduler.preempted), windows: config.gpu.windows, suggested: hub.suggestedWindows, enforce: config.gpu.enforce,
          seen: hub.seenPeaks(), proxies: { ollama: Boolean(config.proxy?.ollama?.enabled), llamaswap: Boolean(config.proxy?.llamaswap?.enabled) },
        });
      }
      if (p === '/api/audit') {
        let lines = []; try { lines = fs.readFileSync(path.join(config.stateDir, 'audit.log'), 'utf8').trim().split('\n').slice(-150).reverse().map((l) => JSON.parse(l)); } catch { /* none yet */ }
        return send(res, 200, lines);
      }
      if ((m = p.match(/^\/api\/services\/([a-z0-9-]+)\/log$/))) return send(res, 200, hub.tailLog(m[1], Math.min(Number(url.searchParams.get('lines')) || 200, 2000)));
      if ((m = p.match(/^\/api\/services\/([a-z0-9-]+)\/(start|stop|restart|autostart-on|autostart-off|unload-ollama|deploy)$/)) && req.method === 'POST') {
        const b = await body(req);
        const r = await hub.act(m[1], m[2], { force: Boolean(b.force), actor: req.headers.authorization ? String(req.headers['x-localdeck-client'] || 'api').replace(/[^\w.-]/g, '').slice(0, 30) : 'ui' });
        return send(res, r.blocked || r.busy ? 409 : r.ok ? 200 : 500, r);
      }
      if (p === '/api/gpu/settings' && req.method === 'POST') {
        const b = await body(req);
        const patch = { gpu: {} };
        if (typeof b.enforce === 'boolean') patch.gpu.enforce = b.enforce;
        if (Array.isArray(b.windows)) patch.gpu.windows = b.windows.slice(0, 100).map((w) => ({ for: String(w.for), days: w.days, start: String(w.start), end: String(w.end), label: String(w.label || '').slice(0, 60), mb: w.mb ? Number(w.mb) : undefined, leadMin: w.leadMin ?? 10, enabled: w.enabled !== false }));
        const trial = { ...config, gpu: { ...config.gpu, ...patch.gpu } };
        const errors = validate(trial);
        if (errors.length) return send(res, 400, { error: errors.join('; ') });
        saveConfig(config, patch);
        hub.audit({ actor: 'ui', action: 'gpu-settings', enforce: config.gpu.enforce, windows: config.gpu.windows.length });
        return send(res, 200, { ok: true, gpu: config.gpu });
      }
      const actor = req.headers.authorization ? String(req.headers['x-localdeck-client'] || 'api').replace(/[^\w.-]/g, '').slice(0, 30) : 'ui';
      if (req.method !== 'GET' && actor === 'ui' && p !== '/api/update/self') hub.touchedAt = Date.now(); // somebody is using it: not the moment to restart by itself
      if (hub.fleet && await allRoutes({ req, res, p, url, hub, config, send, body, rawBody, actor, restart })) return;
      if (await shareRoutes({ req, res, p, url, hub, config, send, body, rawBody, actor })) return;
      if (await agentRoutes({ req, res, p, url, hub, config, send, body, actor })) return;
      if (await computerRoutes({ req, res, p, url, hub, config, send, body, actor })) return;
      if (p === '/api/peers/go' && req.method === 'POST' && !config.demo) { // is it there, and can it be shown?
        const b = await body(req); const peer = (config.peers || []).find((x) => x.name === b.name); const r = !peer ? { code: 'link_gone' } : !peer.linkKey ? { code: 'link_first' } : await via.session(peer, true);
        return send(res, r.code ? 409 : 200, r.code ? { error: r.code, code: r.code } : { ok: true, url: atPath(peer.name, String(b.page || '')) });
      }
      if (await extraRoutes({ req, res, p, url, hub, config, send, body, actor, rebuildAssistant })) return;
      if (p === '/api/assistant' && req.method === 'POST') {
        if (!hub.assistant) return send(res, 503, { error: 'assistant not configured', code: 'none' });
        const b = await body(req, 512 * 1024);
        return send(res, 200, await hub.assistant.chat(Array.isArray(b.messages) ? b.messages.slice(-30) : [], { where: b.where, project: b.project ? String(b.project) : '' }));
      }
      if (p === '/api/assistant/info') return send(res, 200, { ...(hub.assistant ? await (hub.assistant.ready || hub.assistant.info).call(hub.assistant) : { available: false }), local: config.demo ? '' : await localAnswerer(config, hub) });
      if (p === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
        res.write(`event: state\ndata: ${JSON.stringify(hub.state)}\n\n`);
        clients.add(res); req.on('close', () => clients.delete(res));
        return;
      }
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      logger.warn(`${req.method} ${p}: ${e.stack || e}`);
      return send(res, e.status || 500, { error: e.message });
    }
  });

  // A page is some forty files. The browser asks about each one again (so an update shows at once), and gets only
  // "still the same" for those it has; what it does not have goes out packed.
  const packed = new Map(); // file -> { tag, body }
  function serveStatic(p, req, res) {
    let file = p === '/' ? '/index.html' : p === '/widget' ? '/widget.html' : p;
    try { file = decodeURIComponent(file); } catch { file = '\0'; } if (file.includes('\0')) return send(res, 400, { error: 'bad address' });
    file = path.normalize(path.join(WEB, file));
    let st = file.startsWith(WEB + path.sep) ? fs.statSync(file, { throwIfNoEntry: false }) : null; if (!st?.isFile()) { file = path.join(WEB, 'index.html'); st = fs.statSync(file); }
    const tag = `W/"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`; const type = TYPES[path.extname(file)] || 'application/octet-stream';
    // The status widget may be framed by another dashboard (Homarr, Homepage iframe); nothing else may.
    const frame = path.basename(file) === 'widget.html' ? '*' : "'none'";
    const head = {
      'content-type': type, 'cache-control': 'no-cache', etag: tag, vary: 'accept-encoding',
      'content-security-policy': `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors ${frame}`,
    };
    if (String(req.headers['if-none-match'] || '').includes(tag)) { res.writeHead(304, head); return res.end(); }
    if (st.size > 1000 && /text|json|javascript|svg|manifest/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      let k = packed.get(file); if (k?.tag !== tag) packed.set(file, k = { tag, body: zlib.gzipSync(fs.readFileSync(file)) });
      res.writeHead(200, { ...head, 'content-encoding': 'gzip', 'content-length': k.body.length }); return res.end(req.method === 'HEAD' ? undefined : k.body);
    }
    res.writeHead(200, { ...head, 'content-length': st.size }); if (req.method === 'HEAD') return res.end(); fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  return server;
}
