// Ask LocalDeck for GPU memory before loading a model. No dependencies (Node 18+).
//
//   import { withVram } from './localdeck-gpu.js';
//   await withVram({ mb: 6000, client: 'my-app' }, async () => { await loadAndRun(); });
//
// LOCALDECK_URL (default http://127.0.0.1:8800), LOCALDECK_TOKEN when calling from another machine.
// If LocalDeck is not running the work runs anyway, unless strict: true.

const URL_BASE = (process.env.LOCALDECK_URL || 'http://127.0.0.1:8800').replace(/\/+$/, '');

async function call(method, path, body) {
  const headers = { 'content-type': 'application/json' };
  if (process.env.LOCALDECK_TOKEN) headers.authorization = `Bearer ${process.env.LOCALDECK_TOKEN}`;
  const r = await fetch(URL_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

export const requestLease = ({ mb, client = 'node', priority, ttlSec = 600, owner }) =>
  call('POST', '/api/gpu/lease', { client, mb, ttlSec, ...(priority != null ? { priority } : {}), ...(owner ? { owner } : {}) });
export const releaseLease = (id) => call('DELETE', `/api/gpu/lease/${encodeURIComponent(id)}`);

export async function withVram({ mb, client = 'node', priority, waitSec = 600, ttlSec = 600, strict = false, owner }, work) {
  const deadline = Date.now() + waitSec * 1000;
  let lease;
  for (;;) {
    let res;
    try { res = await requestLease({ mb, client, priority, ttlSec, owner }); } catch (e) {
      if (strict) throw new Error(`LocalDeck unreachable: ${e.message}`);
      return work(null);
    }
    if (String(res.data.decision || '').startsWith('grant')) { lease = res.data.lease; break; }
    if (Date.now() >= deadline) throw new Error(res.data.reason || `no VRAM after ${waitSec}s`);
    await new Promise((r) => setTimeout(r, Math.min((res.data.retryAfterSec || 15) * 1000, Math.max(1000, deadline - Date.now()))));
  }
  const timer = setInterval(() => { call('POST', `/api/gpu/lease/${lease.id}/renew`, { ttlSec }).catch(() => {}); }, Math.max(30, ttlSec / 3) * 1000);
  timer.unref?.();
  try { return await work(lease); } finally { clearInterval(timer); await releaseLease(lease.id).catch(() => {}); }
}
