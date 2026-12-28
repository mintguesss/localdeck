// VRAM-aware model proxies. Point a program at the proxy port instead of the
// model server and it gets the scheduler for free: before a request that would
// load a model, the proxy asks for a lease sized to that model, waits (or
// answers 503) when higher-priority work holds the GPU, then forwards the
// request untouched and streams the answer back. Each model call goes into the
// AI call log (model, project, ok; never the content).
//
// Two backends:
//   ollama     Ollama's own API and its OpenAI-compatible /v1 routes.
//              Sizes come from /api/tags, loaded models from /api/ps.
//   llamaswap  llama-swap (it starts llama.cpp & co. on demand per model).
//              Sizes come from proxy.llamaswap.models { name: MB } or defaultMB,
//              loaded models from GET /running.
import http from 'node:http';
import { fromElsewhere, ownName } from '../server/pair.js';

const MOST = 256 * 1048576; // a request with many pictures in it is still far below this

const OLLAMA_LOADS = new Set(['/api/generate', '/api/chat', '/api/embed', '/api/embeddings', '/v1/chat/completions', '/v1/completions', '/v1/embeddings', '/v1/responses']);
const OPENAI_LOADS = new Set(['/v1/chat/completions', '/v1/completions', '/v1/embeddings', '/v1/responses', '/v1/rerank', '/v1/audio/transcriptions', '/completion', '/infill', '/rerank']);

export function estimateMB(sizeBytes, numCtx = 4096) {
  if (!sizeBytes) return 4000;
  return Math.round(sizeBytes / 1048576 * 1.1 + 300 + numCtx / 8);
}

// llama-swap's /running: { running: [{ model, state }] } (older builds: a bare array).
export function parseRunning(j) {
  const list = Array.isArray(j) ? j : Array.isArray(j?.running) ? j.running : [];
  return list.filter((m) => !m.state || /ready|starting|running/i.test(m.state)).map((m) => String(m.model || m.name || m.id || '')).filter(Boolean);
}

function ownerOf(hub, kind) {
  if (kind === 'ollama') return hub.services.find((s) => s.gpu?.preempt === 'ollama-unload')?.id;
  const px = hub.config.proxy.llamaswap;
  return px.owner || hub.services.find((s) => (typeof s.gpu?.unload === 'string' ? s.gpu.unload : s.gpu?.unload?.preset) === 'llama-swap')?.id;
}

export function backend(kind, cfg, fetchImpl = fetch) {
  const get = async (p) => (await fetchImpl(`${cfg.upstream}${p}`, { signal: AbortSignal.timeout(3000) })).json();
  if (kind === 'ollama') {
    let tags = { at: 0, sizes: new Map() };
    return {
      loads: OLLAMA_LOADS,
      skip: (j) => j.keep_alive === 0 || j.keep_alive === '0',
      // how big the file is; 0 when this Ollama does not have it, null when it does not say
      async has(model) {
        if (Date.now() - tags.at > 60000) { try { const j = await get('/api/tags'); tags = { at: Date.now(), sizes: new Map((j.models || []).map((m) => [m.name, m.size])) }; } catch { if (!tags.at) return null; } }
        return tags.sizes.get(model) || tags.sizes.get(`${model}:latest`) || 0;
      },
      async sizeMB(model, numCtx) { return estimateMB(await this.has(model) || 0, numCtx); },
      async isLoaded(model) { try { const j = await get('/api/ps'); return (j.models || []).some((m) => m.name === model || m.name === `${model}:latest`); } catch { return false; } },
    };
  }
  if (kind === 'llamaswap') {
    return {
      loads: OPENAI_LOADS,
      skip: () => false,
      async has() { return 1; },
      async sizeMB(model) { return Number(cfg.models?.[model]) || Number(cfg.defaultMB) || 6000; },
      async isLoaded(model) { try { return parseRunning(await get('/running')).includes(model); } catch { return false; } },
    };
  }
  throw new Error(`unknown proxy kind ${kind}`);
}

// lend: this one answers for a linked computer (src/crew.js), so it never asks another one itself.
export function createModelProxy({ hub, config, kind = 'ollama', logger = console, fetchImpl = fetch, lend = false }) {
  const cfg = config.proxy[kind];
  const upstream = new URL(cfg.upstream);
  const be = backend(kind, cfg, fetchImpl);
  const tag = lend ? 'lent' : kind === 'ollama' ? 'ollama-proxy' : 'llamaswap-proxy';
  const ctx = () => ({ gpu: hub.state.gpu, gpus: hub.state.gpus, services: hub.services, statuses: hub.state.statuses || {} });

  async function lease(model, numCtx, waitSec = cfg.waitSec ?? 120) {
    // what it really took last time beats an estimate; a bigger context than usual still counts
    const guess = await be.sizeMB(model, numCtx); const seen = kind === 'ollama' ? hub.measured?.get(model)?.mb : null;
    const mb = seen ? (numCtx > 8192 ? Math.max(seen, guess) : seen) : guess;
    const deadline = Date.now() + waitSec * 1000;
    for (;;) {
      const r = await hub.scheduler.requestLease({ client: `${tag}:${model}`.slice(0, 60), mb, owner: ownerOf(hub, kind), ttlSec: 600 }, ctx());
      if (r.decision === 'grant') return { ok: true, id: r.lease.id, mb };
      if (r.decision !== 'wait' || Date.now() > deadline) return { ok: false, reason: r.reason || 'GPU reserved' };
      await new Promise((res) => setTimeout(res, (r.retryAfterSec ? Math.min(r.retryAfterSec, 5) : 3) * 1000));
    }
  }

  async function handle(req, res, body, url = req.url) {
    const p = new URL(url, 'http://x').pathname;
    let model = null; let numCtx = 4096; let grant = null;
    if (req.method === 'POST' && be.loads.has(p) && (lend || !fromElsewhere(req))) { // a web page elsewhere gets no room made for it; the model server decides about it
      try { const j = JSON.parse(body.toString('utf8') || '{}'); model = j.model; numCtx = j.options?.num_ctx || 4096; if (be.skip(j)) model = null; } catch { /* forward as is */ }
      if (model && !(await be.isLoaded(model))) {
        // no room, or no such model here: a linked computer may lend its own
        const share = !lend && kind === 'ollama' && config.proxy.ollama.borrow === true && hub.crew; const has = share ? await be.has(model) !== 0 : true;
        grant = has ? await lease(model, numCtx, share || lend ? 0 : undefined) : { ok: false };
        if (!grant.ok && share) {
          const from = await hub.crew.lenderFor(model).catch(() => null); const started = Date.now(); const code = from ? await hub.crew.borrow(from, { path: url, body, res }).catch(() => null) : null;
          if (code) { hub.calls?.add({ source: tag, provider: 'local', model, project: String(req.headers['x-localdeck-project'] || req.headers['user-agent'] || '').split(/[\s/]/)[0].slice(0, 40), ok: code < 400, ms: Date.now() - started, on: from.name }); return undefined; }
          if (res.headersSent) return res.end(); grant = has ? await lease(model, numCtx) : { ok: true };
        }
        if (!grant.ok) {
          hub.audit({ actor: tag, action: 'refused', model, reason: grant.reason });
          res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '30' });
          return res.end(JSON.stringify({ error: `LocalDeck: the GPU is reserved for higher-priority work (${grant.reason}). Try again later.` }));
        }
      }
    }
    const { cookie, authorization, ...mine } = req.headers; const headers = { ...(lend ? { 'content-type': mine['content-type'] || 'application/json' } : req.headers), host: upstream.host, 'content-length': body.length };
    const up = http.request({ hostname: upstream.hostname, port: upstream.port, path: url, method: req.method, headers }, (ur) => {
      res.writeHead(ur.statusCode, ur.headers);
      const started = Date.now();
      ur.on('data', (c) => res.write(c));
      ur.on('end', () => {
        res.end();
        if (grant?.id) hub.scheduler.releaseLease(grant.id);
        if (model) hub.calls?.add({ source: tag, provider: 'local', model, project: String(req.headers['x-localdeck-project'] || req.headers['user-agent'] || '').split(/[\s/]/)[0].slice(0, 40), ok: ur.statusCode < 400, ms: Date.now() - started });
      });
    });
    up.on('error', (e) => {
      if (grant?.id) hub.scheduler.releaseLease(grant.id);
      if (!res.headersSent) { res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: `LocalDeck proxy: ${kind} not reachable (${e.message})` })); } else res.end();
    });
    up.end(body); return undefined;
  }
  const server = http.createServer(async (req, res) => {
    const no = (code, error) => { if (!res.headersSent) res.writeHead(code, { 'content-type': 'application/json', connection: 'close' }); res.end(JSON.stringify({ error: `LocalDeck proxy: ${error}` })); };
    try {
      if (!ownName(req.headers.host)) return no(403, 'this address is not one of this computer'); new URL(req.url, 'http://x');
      const chunks = []; let size = 0; for await (const c of req) { size += c.length; if (size > MOST) return no(413, 'request too large'); chunks.push(c); }
      return await handle(req, res, Buffer.concat(chunks));
    } catch (e) { return no(400, e.message); } // cut off halfway, or no address at all
  });
  server.handle = handle; server.be = be;
  server.on('error', (e) => logger.warn(`${kind} proxy: ${e.message}`));
  return server;
}

// Kept for callers of the 0.2 API.
export const createOllamaProxy = (opts) => createModelProxy({ ...opts, kind: 'ollama' });
