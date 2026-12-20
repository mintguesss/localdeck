// Other machines: each peer is another LocalDeck. This one polls their state
// with their token and keeps a short summary, so one dashboard shows them all.
export function summarize(name, url, st, cfg) {
  const services = cfg?.services || [];
  const up = services.filter((s) => st.statuses?.[s.id]?.up).length;
  return {
    name, url, ok: true, at: new Date().toISOString(), host: st.host, platform: st.platform,
    gpu: st.gpu ? { name: st.gpu.name, usedMB: st.gpu.usedMB, totalMB: st.gpu.totalMB, utilPct: st.gpu.utilPct } : null,
    cpuPct: st.cpuPct, mem: st.mem, services: { up, total: services.length, down: services.filter((s) => !s.optional && !st.statuses?.[s.id]?.up).map((s) => s.name || s.id) },
    alerts: (st.alerts || []).length,
  };
}

export async function pollPeer(peer, fetchImpl = fetch) {
  const token = peer.tokenEnv ? process.env[peer.tokenEnv] : peer.token;
  const base = String(peer.url).replace(/\/+$/, '');
  const headers = token ? { authorization: `Bearer ${token}`, 'x-localdeck-client': 'peer' } : {};
  try {
    const [s, c] = await Promise.all(['/api/state', '/api/config'].map((p) => fetchImpl(base + p, { headers, signal: AbortSignal.timeout(6000) })));
    if (!s.ok) return { name: peer.name, url: base, ok: false, error: s.status === 401 ? 'token rejected' : `HTTP ${s.status}`, at: new Date().toISOString() };
    return summarize(peer.name, base, await s.json(), c.ok ? await c.json() : null);
  } catch (e) { return { name: peer.name, url: base, ok: false, error: e.name === 'TimeoutError' ? 'no answer' : e.message, at: new Date().toISOString() }; }
}
