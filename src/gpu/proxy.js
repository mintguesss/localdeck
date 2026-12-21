// VRAM-aware Ollama proxy. Point a program at this port instead of 11434 and
// it gets the scheduler for free: before a request that would load a model,
// the proxy asks for a lease sized to that model, waits (or answers 503) when
// higher-priority work holds the GPU, then forwards the request untouched and
// streams the answer back. Each model call goes into the AI call log
// (model, project, ok; never the content).
import http from 'node:http';

const LOADS = new Set(['/api/generate', '/api/chat', '/api/embed', '/api/embeddings', '/v1/chat/completions', '/v1/completions', '/v1/embeddings', '/v1/responses']);

export function estimateMB(sizeBytes, numCtx = 4096) {
  if (!sizeBytes) return 4000;
  return Math.round(sizeBytes / 1048576 * 1.1 + 300 + numCtx / 8);
}

export function createOllamaProxy({ hub, config, logger = console, fetchImpl = fetch }) {
  const cfg = config.proxy.ollama;
  const upstream = new URL(cfg.upstream);
  let tags = { at: 0, sizes: new Map() };
  const owner = () => hub.services.find((s) => s.gpu?.preempt === 'ollama-unload')?.id;
  const ctx = () => ({ gpu: hub.state.gpu, services: hub.services, statuses: hub.state.statuses || {} });

  async function sizeOf(model) {
    if (Date.now() - tags.at > 60000) {
      try { const j = await (await fetchImpl(`${cfg.upstream}/api/tags`, { signal: AbortSignal.timeout(3000) })).json(); tags = { at: Date.now(), sizes: new Map((j.models || []).map((m) => [m.name, m.size])) }; } catch { /* keep old */ }
    }
    return tags.sizes.get(model) || tags.sizes.get(`${model}:latest`) || 0;
  }
  async function isLoaded(model) {
    try { const j = await (await fetchImpl(`${cfg.upstream}/api/ps`, { signal: AbortSignal.timeout(3000) })).json(); return (j.models || []).some((m) => m.name === model || m.name === `${model}:latest`); } catch { return false; }
  }

  async function lease(model, numCtx) {
    const mb = estimateMB(await sizeOf(model), numCtx);
    const deadline = Date.now() + (cfg.waitSec ?? 120) * 1000;
    for (;;) {
      const r = await hub.scheduler.requestLease({ client: `ollama-proxy:${model}`.slice(0, 60), mb, owner: owner(), ttlSec: 600 }, ctx());
      if (r.decision === 'grant') return { ok: true, id: r.lease.id, mb };
      if (r.decision !== 'wait' || Date.now() > deadline) return { ok: false, reason: r.reason || 'GPU reserved' };
      await new Promise((res) => setTimeout(res, 3000));
    }
  }

  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const p = new URL(req.url, 'http://x').pathname;
    let model = null; let numCtx = 4096; let grant = null;
    if (req.method === 'POST' && LOADS.has(p)) {
      try { const j = JSON.parse(body.toString('utf8') || '{}'); model = j.model; numCtx = j.options?.num_ctx || 4096; if (j.keep_alive === 0 || j.keep_alive === '0') model = null; } catch { /* forward as is */ }
      if (model && !(await isLoaded(model))) {
        grant = await lease(model, numCtx);
        if (!grant.ok) {
          hub.audit({ actor: 'ollama-proxy', action: 'refused', model, reason: grant.reason });
          res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '30' });
          return res.end(JSON.stringify({ error: `LocalDeck: the GPU is reserved for higher-priority work (${grant.reason}). Try again later.` }));
        }
      }
    }
    const headers = { ...req.headers, host: upstream.host, 'content-length': body.length };
    const up = http.request({ hostname: upstream.hostname, port: upstream.port, path: req.url, method: req.method, headers }, (ur) => {
      res.writeHead(ur.statusCode, ur.headers);
      const started = Date.now();
      ur.on('data', (c) => res.write(c));
      ur.on('end', () => {
        res.end();
        if (grant?.id) hub.scheduler.releaseLease(grant.id);
        if (model) hub.calls?.add({ source: 'ollama-proxy', provider: 'local', model, project: String(req.headers['x-localdeck-project'] || req.headers['user-agent'] || '').split(/[\s/]/)[0].slice(0, 40), ok: ur.statusCode < 400, ms: Date.now() - started });
      });
    });
    up.on('error', (e) => {
      if (grant?.id) hub.scheduler.releaseLease(grant.id);
      if (!res.headersSent) { res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: `LocalDeck proxy: Ollama not reachable (${e.message})` })); } else res.end();
    });
    up.end(body);
  });
  server.on('error', (e) => logger.warn(`ollama proxy: ${e.message}`));
  return server;
}
