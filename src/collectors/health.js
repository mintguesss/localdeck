// HTTP health probes. Only GET, short timeout, body kept small.
export async function probe(url, { timeoutMs = 3000 } = {}) {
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
