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
