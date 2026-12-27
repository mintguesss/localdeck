import net from 'node:net';

// Does anybody answer at this port? The surest way to tell that a program runs.
export async function answers(port, { hosts = ['127.0.0.1', '::1'], timeoutMs = 800 } = {}) {
  const one = (host) => new Promise((resolve) => { const s = net.connect({ port, host }); const end = (v) => { s.destroy(); resolve(v); }; s.setTimeout(timeoutMs, () => end(false)); s.once('connect', () => end(true)); s.once('error', () => end(false)); });
  return (await Promise.all(hosts.map(one))).some(Boolean);
}

// HTTP health probes. Only GET, short timeout, body kept small.
// target: "http://..." or { url } (what the service form and Discover write).
export async function probe(target, { timeoutMs = 3000 } = {}) {
  const url = typeof target === 'string' ? target : target?.url;
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
    const text = (await res.text()).slice(0, 4000);
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { ok: res.status < 400 || res.status === 401 || res.status === 403, status: res.status, ms: Date.now() - started, json };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - started, error: e.name === 'TimeoutError' ? 'timeout' : String(e.message || e) };
  }
}
