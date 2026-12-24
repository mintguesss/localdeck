// Other machines: each peer is another LocalDeck. This one reads their status
// with their read-only token, so one dashboard shows them all and can change
// nothing over there. A login token works too; it is only more than this needs.
const reach = new Map(); // address + token -> true when the token opens everything

export function summarize(name, url, w, { full = false } = {}) {
  return {
    name, url, ok: true, at: new Date().toISOString(), host: w.host || '', platform: w.platform || '', battery: w.battery ?? null, full,
    gpu: w.gpu ? { name: w.gpu, usedMB: w.vramUsedMB, totalMB: w.vramTotalMB, utilPct: w.gpuUtilPct } : null,
    cpuPct: w.cpuPct ?? null, memPct: w.memPct ?? null, services: { up: w.servicesUp || 0, total: w.servicesTotal || 0, down: w.down || [] },
    alerts: w.alerts || 0,
  };
}

// code: rejected (wrong token), silent (off, asleep, no LocalDeck), http, other (something else answers there)
export async function pollPeer(peer, fetchImpl = fetch) {
  const token = peer.tokenEnv ? process.env[peer.tokenEnv] : peer.token;
  const base = String(peer.url).replace(/\/+$/, '');
  const headers = token ? { authorization: `Bearer ${token}`, 'x-localdeck-client': 'peer' } : {};
  const get = (p) => fetchImpl(base + p, { headers, signal: AbortSignal.timeout(6000) });
  const bad = (code, error) => ({ name: peer.name, url: base, ok: false, code, error, at: new Date().toISOString() });
  let r;
  try { r = await get('/api/widget'); } catch (e) { return bad('silent', e.name === 'TimeoutError' ? 'no answer' : e.message); }
  if (r.status === 401) return bad('rejected', 'token rejected');
  if (!r.ok) return bad('http', `HTTP ${r.status}`);
  const w = await r.json().catch(() => null);
  if (typeof w?.servicesTotal !== 'number') return bad('other', 'not a LocalDeck');
  // Asked once per token, on a route the read-only token cannot open.
  const key = `${base}\n${token}`;
  if (token && !reach.has(key)) { const s = await get('/api/peers').then((x) => x.status, () => 0); if (s === 200 || s === 401) reach.set(key, s === 200); }
  return summarize(peer.name, base, w, { full: reach.get(key) === true });
}
